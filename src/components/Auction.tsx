import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import type { Franchise, LotData, RoomData } from "../lib/types";
import { BLOCK_LABEL, canBid, formatLakhs, ROLE_LABEL } from "../../shared/rules";
import { useCountdown, useServerOffset } from "../lib/clock";
import { buzz, isMuted, say, setMuted, sfx, spoken, unlock } from "../lib/sound";
import { Crest, Pill, flag } from "./ui";

type Tab = "bids" | "squads" | "next" | "ai";

export default function Auction({ data, token, online }: { data: RoomData; token: string; online: boolean }) {
  const { room, franchises, isHost, myFranchiseId } = data;
  const lotData = useQuery(api.lots.current, { roomId: room._id });
  const offset = useServerOffset();
  const byId = useMemo(() => new Map(franchises.map((f) => [f._id, f])), [franchises]);
  const me = myFranchiseId ? byId.get(myFranchiseId) : undefined;
  const [tab, setTab] = useState<Tab>("bids");
  const [muted, setMutedState] = useState(isMuted());

  const lot = lotData?.lot;
  const paused = room.status === "paused";
  const leftLive = useCountdown(lot?.endsAt, offset);
  const left = paused ? (lot?.pausedMs ?? 0) : leftLive;

  const call = useAuctioneer(lotData, byId, left, paused);

  return (
    <div className="min-h-full flex flex-col" onPointerDown={unlock}>
      <TopBar
        code={room.code}
        lotNo={Math.min(room.lotsDone + 1, room.totalLots)}
        total={room.totalLots}
        isHost={isHost}
        paused={paused}
        roomId={room._id}
        token={token}
        muted={muted}
        onMute={() => {
          setMuted(!muted);
          setMutedState(!muted);
        }}
      />
      <SeatStrip franchises={franchises} lot={lot} myId={myFranchiseId} squadMax={room.config.squadMax} />

      <main className="flex-1 w-full max-w-5xl mx-auto px-3 sm:px-4 pb-44 lg:grid lg:grid-cols-[1fr_340px] lg:gap-4">
        <div>
          {lotData ? (
            <Podium d={lotData} byId={byId} left={left} paused={paused} call={call} cfg={room.config} />
          ) : (
            <div className="mt-6 rounded-3xl bg-panel border border-line p-10 text-center text-slate-400">Setting up the first lot…</div>
          )}
        </div>
        <aside className="mt-3 lg:mt-3">
          <Tabs tab={tab} setTab={setTab} />
          <div className="rounded-b-2xl bg-panel border border-t-0 border-line p-3 min-h-40 max-h-[50vh] overflow-y-auto">
            {tab === "bids" && <Feed d={lotData} byId={byId} />}
            {tab === "squads" && <Squads data={data} initial={myFranchiseId ?? franchises[0]._id} />}
            {tab === "next" && <Upcoming d={lotData} />}
            {tab === "ai" && <AiTalk data={data} byId={byId} />}
          </div>
        </aside>
      </main>

      <ActionBar d={lotData} me={me} data={data} token={token} paused={paused} online={online} left={left} byId={byId} />
    </div>
  );
}

// ---------- auctioneer: derive calls from state changes, no extra server writes ----------

function useAuctioneer(d: LotData | null | undefined, byId: Map<string, Franchise>, left: number, paused: boolean) {
  const prev = useRef<{ id: string; status: string; bid?: number; leader?: string; version: number } | null>(null);
  const flags = useRef<{ key: string; once: boolean; twice: boolean; hesitate: boolean }>({ key: "", once: false, twice: false, hesitate: false });
  const [line, setLine] = useState("");

  useEffect(() => {
    if (!d) return;
    const { lot, player } = d;
    const p = prev.current;
    const leader = lot.leaderId ? byId.get(lot.leaderId) : undefined;
    const amount = lot.currentBid;
    const speak = (text: string, show = text) => {
      setLine(show);
      say(text);
    };

    if (!p || p.id !== lot._id) {
      if (lot.status === "intro") speak(`Next up, ${player.name}. Base price ${spoken(player.base)}.`, `Next up: ${player.name}, base ${formatLakhs(player.base)}`);
    } else if (p.status !== lot.status || p.bid !== amount) {
      if (lot.status === "entry" && !leader && p.status === "intro") {
        speak(`Who'll start me at ${spoken(player.base)}?`, `Who'll start me at ${formatLakhs(player.base)}?`);
      } else if (amount !== undefined && p.bid !== amount && leader) {
        sfx.paddle();
        speak(`${spoken(amount)}, ${leader.name}.`, `${formatLakhs(amount)} — ${leader.name}`);
      } else if (p.status === "duel" && lot.status === "entry" && leader && amount !== undefined) {
        const dropped = byId.get(lot.droppedIds[lot.droppedIds.length - 1] ?? "");
        speak(
          `${dropped ? dropped.name + " are out. " : ""}${spoken(amount)} with ${leader.name}. Anyone else?`,
          `${dropped ? dropped.short + " out. " : ""}${formatLakhs(amount)} with ${leader.short}. Anyone else?`,
        );
      } else if (lot.status === "sold" && leader && amount !== undefined) {
        sfx.gavel();
        buzz(60);
        speak(`Sold! ${player.name} to ${leader.name} for ${spoken(amount)}.`, `SOLD to ${leader.name} for ${formatLakhs(amount)}`);
      } else if (lot.status === "unsold") {
        sfx.thud();
        speak(`${player.name} goes unsold.`, `${player.name} — unsold`);
      }
    }
    prev.current = { id: lot._id, status: lot.status, bid: amount, leader: lot.leaderId, version: lot.version };
  }, [d, byId]);

  // Going once / going twice / hesitation, from time left only.
  useEffect(() => {
    if (!d || paused) return;
    const { lot } = d;
    const key = `${lot._id}:${lot.version}`;
    if (flags.current.key !== key) flags.current = { key, once: false, twice: false, hesitate: false };
    const f = flags.current;
    const leader = lot.leaderId ? byId.get(lot.leaderId) : undefined;
    if (lot.status === "entry" && leader && lot.currentBid !== undefined) {
      if (!f.once && left > 0 && left <= 6000) {
        f.once = true;
        setLine(`Going once… ${formatLakhs(lot.currentBid)} to ${leader.short}`);
        say("Going once.");
      } else if (!f.twice && left > 0 && left <= 3000) {
        f.twice = true;
        setLine(`Going twice… ${formatLakhs(lot.currentBid)} to ${leader.short}`);
        say("Going twice.");
        sfx.heartbeat();
      }
    }
    if (lot.status === "duel" && lot.chaserId && !f.hesitate && left > 0 && left <= 5000) {
      f.hesitate = true;
      const chaser = byId.get(lot.chaserId);
      if (chaser) {
        setLine(`Back to you, ${chaser.short}?`);
        say(`Back to you, ${chaser.name}?`);
      }
    }
  }, [d, left, paused, byId]);

  return line;
}

// ---------- layout pieces ----------

function TopBar(props: {
  code: string;
  lotNo: number;
  total: number;
  isHost: boolean;
  paused: boolean;
  roomId: Id<"rooms">;
  token: string;
  muted: boolean;
  onMute: () => void;
}) {
  const pause = useMutation(api.rooms.pause);
  const resume = useMutation(api.rooms.resume);
  const skip = useMutation(api.rooms.skip);
  return (
    <header className="sticky top-0 z-30 bg-hall/90 backdrop-blur border-b border-line">
      <div className="max-w-5xl mx-auto px-3 sm:px-4 h-12 flex items-center gap-2">
        <span className="font-extrabold">🏏 <span className="text-gold">Paddle Up</span></span>
        <span className="text-xs text-slate-400 font-mono">{props.code}</span>
        <span className="text-xs text-slate-400 ml-auto tabular">
          Lot {props.lotNo}/{props.total}
        </span>
        <button onClick={props.onMute} className="w-9 h-9 rounded-lg bg-panel-2 grid place-items-center" aria-label={props.muted ? "Unmute" : "Mute"}>
          {props.muted ? "🔇" : "🔊"}
        </button>
        {props.isHost && (
          <>
            <button
              onClick={() => (props.paused ? resume : pause)({ token: props.token, roomId: props.roomId })}
              className="h-9 px-3 rounded-lg bg-panel-2 text-sm font-semibold"
            >
              {props.paused ? "Resume" : "Pause"}
            </button>
            {!props.paused && (
              <button onClick={() => skip({ token: props.token, roomId: props.roomId })} className="h-9 px-3 rounded-lg bg-panel-2 text-sm hidden sm:block">
                Skip
              </button>
            )}
          </>
        )}
      </div>
    </header>
  );
}

function SeatStrip({ franchises, lot, myId, squadMax }: { franchises: Franchise[]; lot?: LotData["lot"]; myId: string | null; squadMax: number }) {
  return (
    <div className="border-b border-line bg-panel/60">
      <div className="max-w-5xl mx-auto flex gap-2 overflow-x-auto no-scrollbar px-3 sm:px-4 py-2">
        {franchises.map((f) => {
          const leading = lot?.leaderId === f._id;
          const chasing = lot?.chaserId === f._id;
          const passed = lot?.passedIds.includes(f._id);
          const dim = lot?.status === "duel" && !leading && !chasing;
          return (
            <div
              key={f._id}
              className={`shrink-0 flex items-center gap-2 rounded-xl px-2 py-1.5 border transition ${
                leading ? "border-gold bg-gold/10" : chasing ? "border-sky-400 bg-sky-400/10" : "border-line bg-panel"
              } ${dim || passed ? "opacity-45" : ""}`}
            >
              <Crest f={f} size={30} />
              <div className="leading-tight">
                <div className="text-xs font-bold flex items-center gap-1">
                  {f.short}
                  {f._id === myId && <span className="text-[9px] text-gold">YOU</span>}
                  {f.isBot && <span className="text-[10px]">🤖</span>}
                </div>
                <div className="text-[11px] text-slate-300 tabular">{formatLakhs(f.purse)}</div>
                <div className="text-[10px] text-slate-500 tabular">
                  {f.squadCount}/{squadMax} · ✈{f.overseasCount}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Ring({ frac, children, colour }: { frac: number; children: React.ReactNode; colour: string }) {
  const r = 44;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative w-24 h-24 sm:w-28 sm:h-28 shrink-0">
      <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90">
        <circle cx="50" cy="50" r={r} stroke="#263049" strokeWidth="7" fill="none" />
        <circle
          cx="50"
          cy="50"
          r={r}
          stroke={colour}
          strokeWidth="7"
          fill="none"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - Math.max(0, Math.min(1, frac)))}
          style={{ transition: "stroke-dashoffset .1s linear, stroke .3s" }}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center">{children}</div>
    </div>
  );
}

function Podium({
  d,
  byId,
  left,
  paused,
  call,
  cfg,
}: {
  d: LotData;
  byId: Map<string, Franchise>;
  left: number;
  paused: boolean;
  call: string;
  cfg: RoomData["room"]["config"];
}) {
  const { lot, player, valuation } = d;
  const leader = lot.leaderId ? byId.get(lot.leaderId) : undefined;
  const chaser = lot.chaserId ? byId.get(lot.chaserId) : undefined;
  const total = (lot.status === "duel" ? cfg.turnSec : lot.status === "entry" ? cfg.entrySec : lot.status === "intro" ? cfg.introSec : cfg.soldSec) * 1000;
  const frac = left / total;
  const colour = lot.status === "duel" ? "#38bdf8" : frac > 0.4 ? "#f5b942" : frac > 0.2 ? "#f59e0b" : "#ef4444";

  return (
    <section key={lot._id} className="mt-3 rounded-3xl bg-gradient-to-b from-panel-2 to-panel border border-line p-4 sm:p-5 relative overflow-hidden">
      <div className="flex items-center gap-2 text-xs">
        <Pill tone="gold">{player.pool}</Pill>
        <Pill>{ROLE_LABEL[player.role]}</Pill>
        {player.bowl !== "none" && <Pill tone="sky">{player.bowl === "spin" ? "Spin" : "Pace"}</Pill>}
        {player.overseas && <Pill tone="rose">✈ Overseas</Pill>}
      </div>

      <div className="mt-3 flex items-start gap-4 animate-flipin">
        <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-black/30 grid place-items-center text-3xl shrink-0">{flag(player.country)}</div>
        <div className="min-w-0">
          <h2 className="text-2xl sm:text-3xl font-extrabold leading-tight">{player.name}</h2>
          <div className="text-sm text-slate-400 mt-0.5">
            {player.country} · Rating <span className="text-slate-200 font-semibold">{player.rating}</span>
          </div>
          <div className="mt-1.5 h-1.5 w-40 rounded-full bg-black/40 overflow-hidden">
            <div className="h-full bg-gold" style={{ width: `${player.rating}%` }} />
          </div>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2 text-sm">
        <div className="rounded-xl bg-black/25 px-3 py-2">
          <div className="text-[11px] uppercase text-slate-400">Base</div>
          <div className="font-bold tabular">{formatLakhs(player.base)}</div>
        </div>
        <div className="rounded-xl bg-black/25 px-3 py-2">
          <div className="text-[11px] uppercase text-slate-400">Fair range</div>
          <div className="font-bold tabular">
            {formatLakhs(valuation.low)} – {formatLakhs(valuation.high)}
          </div>
        </div>
      </div>

      <div className="mt-4 flex items-center gap-4">
        <Ring frac={lot.status === "sold" || lot.status === "unsold" ? 0 : frac} colour={colour}>
          <div className="text-center">
            <div className="text-2xl sm:text-3xl font-extrabold tabular">{paused ? "⏸" : Math.ceil(left / 1000)}</div>
            <div className="text-[10px] uppercase text-slate-400">{paused ? "paused" : lot.status}</div>
          </div>
        </Ring>
        <div className="min-w-0 flex-1">
          <div className="text-[11px] uppercase tracking-wider text-slate-400">Current bid</div>
          <div key={lot.currentBid} className="text-4xl sm:text-5xl font-black tabular text-gold animate-pop">
            {lot.currentBid !== undefined ? formatLakhs(lot.currentBid) : "—"}
          </div>
          <div className="text-sm mt-1 truncate">
            {leader ? (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full" style={{ background: leader.colour }} />
                {leader.name}
              </span>
            ) : (
              <span className="text-slate-400">No bids yet</span>
            )}
          </div>
        </div>
      </div>

      {lot.status === "duel" && leader && chaser && (
        <div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-2xl bg-black/25 p-3">
          <DuelSide f={leader} label="Leads" />
          <span className="text-xs font-black text-slate-500">VS</span>
          <DuelSide f={chaser} label="To answer" right />
        </div>
      )}

      <p className="mt-4 min-h-6 text-center text-base sm:text-lg font-semibold text-slate-100 italic">“{call || "…"}”</p>

      {lot.status === "sold" && leader && (
        <div className="absolute inset-0 grid place-items-center pointer-events-none">
          <div className="animate-stamp border-4 rounded-xl px-6 py-2 text-4xl sm:text-5xl font-black tracking-widest bg-black/40" style={{ borderColor: leader.colour, color: leader.colour }}>
            SOLD
          </div>
        </div>
      )}
      {lot.status === "unsold" && (
        <div className="absolute inset-0 grid place-items-center pointer-events-none">
          <div className="animate-stamp border-4 border-slate-500 text-slate-400 rounded-xl px-6 py-2 text-3xl sm:text-4xl font-black tracking-widest bg-black/40">
            UNSOLD
          </div>
        </div>
      )}
    </section>
  );
}

function DuelSide({ f, label, right }: { f: Franchise; label: string; right?: boolean }) {
  return (
    <div className={`flex items-center gap-2 min-w-0 ${right ? "flex-row-reverse text-right" : ""}`}>
      <Crest f={f} size={34} />
      <div className="min-w-0">
        <div className="text-sm font-bold truncate">{f.name}</div>
        <div className="text-[11px] text-slate-400">{label}</div>
      </div>
    </div>
  );
}

function Tabs({ tab, setTab }: { tab: Tab; setTab: (t: Tab) => void }) {
  const items: [Tab, string][] = [
    ["bids", "Bids"],
    ["squads", "Squads"],
    ["next", "Up next"],
    ["ai", "AI talk"],
  ];
  return (
    <div className="grid grid-cols-4 rounded-t-2xl bg-panel border border-line overflow-hidden">
      {items.map(([k, label]) => (
        <button key={k} onClick={() => setTab(k)} className={`py-2.5 text-sm font-semibold ${tab === k ? "bg-panel-2 text-gold" : "text-slate-400"}`}>
          {label}
        </button>
      ))}
    </div>
  );
}

function Feed({ d, byId }: { d: LotData | null | undefined; byId: Map<string, Franchise> }) {
  if (!d || d.feed.length === 0) return <p className="text-sm text-slate-500">No bids on this lot yet.</p>;
  return (
    <ul className="space-y-1.5">
      {d.feed.map((b) => {
        const f = byId.get(b.franchiseId);
        if (!f) return null;
        return (
          <li key={b.id} className={`flex items-center gap-2 text-sm ${b.accepted ? "" : "opacity-50 italic"}`}>
            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: f.colour }} />
            <span className="flex-1 truncate">{f.name}</span>
            {b.accepted ? (
              <span className="font-bold tabular">{formatLakhs(b.amount)}</span>
            ) : (
              <span className="text-xs">also tried · {BLOCK_LABEL[b.reason ?? ""] ?? b.reason}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Squads({ data, initial }: { data: RoomData; initial: string }) {
  const [sel, setSel] = useState(initial);
  const f = data.franchises.find((x) => x._id === sel) ?? data.franchises[0];
  const squad = data.players.filter((p) => p.soldTo === f._id).sort((a, b) => (b.soldPrice ?? 0) - (a.soldPrice ?? 0));
  return (
    <div>
      <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-2">
        {data.franchises.map((x) => (
          <button key={x._id} onClick={() => setSel(x._id)} className={`shrink-0 rounded-lg px-2 py-1 text-xs font-bold border ${x._id === f._id ? "border-gold" : "border-line"}`}>
            {x.short}
          </button>
        ))}
      </div>
      <div className="text-xs text-slate-400 mb-2">
        {f.name} · {formatLakhs(f.purse)} left · BAT {f.roleCounts.BAT} · WK {f.roleCounts.WK} · AR {f.roleCounts.AR} · BOWL {f.roleCounts.BOWL}
      </div>
      {squad.length === 0 ? (
        <p className="text-sm text-slate-500">No players yet.</p>
      ) : (
        <ul className="space-y-1">
          {squad.map((p) => (
            <li key={p._id} className="flex items-center gap-2 text-sm">
              <span>{flag(p.country)}</span>
              <span className="flex-1 truncate">{p.name}</span>
              <span className="text-[11px] text-slate-400">{p.role}</span>
              <span className="font-semibold tabular w-16 text-right">{formatLakhs(p.soldPrice ?? 0)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Upcoming({ d }: { d: LotData | null | undefined }) {
  if (!d || d.upcoming.length === 0) return <p className="text-sm text-slate-500">This is the last player.</p>;
  return (
    <ul className="space-y-1.5">
      {d.upcoming.map((p) => (
        <li key={p._id} className="flex items-center gap-2 text-sm">
          <span>{flag(p.country)}</span>
          <span className="flex-1 truncate">{p.name}</span>
          <span className="text-[11px] text-slate-400">{p.pool}</span>
          <span className="tabular text-slate-300">{formatLakhs(p.base)}</span>
        </li>
      ))}
    </ul>
  );
}

function AiTalk({ data, byId }: { data: RoomData; byId: Map<string, Franchise> }) {
  if (data.notes.length === 0) return <p className="text-sm text-slate-500">AI owners explain their moves here.</p>;
  return (
    <ul className="space-y-2">
      {data.notes.map((n) => {
        const f = byId.get(n.franchiseId);
        return (
          <li key={n._id} className="text-sm flex gap-2">
            {f && <Crest f={f} size={24} />}
            <div className="min-w-0">
              <span className="text-xs text-slate-400">
                {f?.short} {f?.persona && `· ${f.persona}`}
              </span>
              <p>{n.text}</p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

// ---------- the paddle ----------

function ActionBar({
  d,
  me,
  data,
  token,
  paused,
  online,
  left,
  byId,
}: {
  d: LotData | null | undefined;
  me?: Franchise;
  data: RoomData;
  token: string;
  paused: boolean;
  online: boolean;
  left: number;
  byId: Map<string, Franchise>;
}) {
  const bid = useMutation(api.lots.bid);
  const pass = useMutation(api.lots.pass);
  const drop = useMutation(api.lots.dropOut);
  const claim = useMutation(api.rooms.claimSeat);
  const [pending, setPending] = useState(false);
  const [toast, setToast] = useState<{ text: string; bad?: boolean } | null>(null);
  const [shake, setShake] = useState(0);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2200);
    return () => clearTimeout(t);
  }, [toast]);

  const shell = (children: React.ReactNode) => (
    <div className="fixed bottom-0 inset-x-0 z-30 bg-hall/95 backdrop-blur border-t border-line px-3 pt-3 pb-safe">
      <div className="max-w-5xl mx-auto">
        {toast && <div className={`mb-2 text-center text-sm font-semibold ${toast.bad ? "text-rose-300" : "text-emerald-300"}`}>{toast.text}</div>}
        {children}
      </div>
    </div>
  );

  if (!me) {
    const bots = data.franchises.filter((f) => f.isBot);
    return shell(
      <div>
        <p className="text-sm text-slate-300 mb-2">You're watching. Take over an AI franchise to bid:</p>
        <div className="flex gap-2 overflow-x-auto no-scrollbar">
          {bots.map((f) => (
            <button key={f._id} onClick={() => claim({ token, franchiseId: f._id })} className="shrink-0 flex items-center gap-2 rounded-xl bg-panel-2 border border-line px-3 py-2">
              <Crest f={f} size={26} />
              <span className="text-sm font-semibold">{f.short}</span>
            </button>
          ))}
          {bots.length === 0 && <span className="text-sm text-slate-500">All seats are taken.</span>}
        </div>
      </div>,
    );
  }
  if (!d) return shell(<Idle text="Waiting for the first lot…" />);

  const { lot, player, nextAmount } = d;
  const cfg = data.room.config;
  const leader = lot.leaderId ? byId.get(lot.leaderId) : undefined;
  const block = canBid(me, player, nextAmount, cfg);
  const dropped = lot.droppedIds.includes(me._id) && !cfg.allowReentry;
  const passed = lot.passedIds.includes(me._id);
  const mine = { purse: formatLakhs(me.purse), squad: `${me.squadCount}/${cfg.squadMax}` };
  const stat = (
    <div className="text-[11px] text-slate-400 mb-2 flex justify-between">
      <span>
        {me.name} · {mine.purse} left · squad {mine.squad} · ✈ {me.overseasCount}/{cfg.overseasCap}
      </span>
      {!online && <span className="text-amber-300">offline</span>}
    </div>
  );

  async function onBid() {
    if (pending || !d) return;
    unlock();
    setPending(true);
    sfx.paddle();
    try {
      const r = await bid({ token, lotId: d.lot._id, amount: d.nextAmount, clientBidId: crypto.randomUUID() });
      if (r.status === "ACCEPTED") {
        buzz(30);
      } else {
        sfx.reject();
        setShake((s) => s + 1);
        const who = r.reason === "STALE" || r.reason === "DUEL_FULL" ? "Someone got there first" : (BLOCK_LABEL[r.reason] ?? r.reason);
        setToast({ text: who, bad: true });
      }
    } catch {
      setToast({ text: "Network hiccup — try again", bad: true });
    } finally {
      setPending(false);
    }
  }

  if (paused) return shell(<>{stat}<Idle text="Auction paused by host" /></>);
  if (lot.status === "intro") return shell(<>{stat}<Idle text={`Get ready: ${player.name}`} /></>);
  if (lot.status === "sold" || lot.status === "unsold")
    return shell(<>{stat}<Idle text={lot.status === "sold" && leader ? `Sold to ${leader.short}` : "Unsold"} /></>);

  const big = "flex-1 rounded-2xl font-extrabold text-lg sm:text-xl py-4 active:scale-[.98] transition disabled:opacity-50";

  if (lot.status === "duel") {
    if (lot.chaserId === me._id) {
      return shell(
        <>
          {stat}
          <div className="flex gap-2">
            <button onClick={() => drop({ token, lotId: lot._id })} className="rounded-2xl bg-panel-2 border border-line px-4 font-semibold">
              Drop out
            </button>
            <button key={shake} disabled={pending || !!block} onClick={onBid} className={`${big} bg-gold text-slate-950 ${shake ? "animate-shake" : ""}`}>
              {block ? BLOCK_LABEL[block] : `Raise to ${formatLakhs(nextAmount)}`}
              <span className="block text-xs font-semibold opacity-70">{Math.ceil(left / 1000)}s to answer</span>
            </button>
          </div>
        </>,
      );
    }
    if (lot.leaderId === me._id) return shell(<>{stat}<Idle text={`You lead at ${formatLakhs(lot.currentBid ?? 0)} — waiting for ${byId.get(lot.chaserId ?? "")?.short ?? "rival"}`} good /></>);
    return shell(<>{stat}<Idle text="Duel in progress — you can enter if one side drops" /></>);
  }

  // entry window
  if (lot.leaderId === me._id) return shell(<>{stat}<Idle text={`You lead at ${formatLakhs(lot.currentBid ?? 0)} — hold your nerve`} good /></>);
  const reason = block ? BLOCK_LABEL[block] : dropped ? BLOCK_LABEL.REENTRY_OFF : null;
  return shell(
    <>
      {stat}
      <div className="flex gap-2">
        <button
          disabled={passed || !!reason}
          onClick={() => pass({ token, lotId: lot._id })}
          className="rounded-2xl bg-panel-2 border border-line px-4 font-semibold disabled:opacity-40"
        >
          {passed ? "Passed" : "Pass"}
        </button>
        <button key={shake} disabled={pending || !!reason} onClick={onBid} className={`${big} bg-gold text-slate-950 ${shake ? "animate-shake" : ""}`}>
          {reason ?? (lot.leaderId ? `Enter at ${formatLakhs(nextAmount)}` : `Open at ${formatLakhs(nextAmount)}`)}
          {!reason && <span className="block text-xs font-semibold opacity-70">{pending ? "Sending…" : "Raise your paddle"}</span>}
        </button>
      </div>
    </>,
  );
}

function Idle({ text, good }: { text: string; good?: boolean }) {
  return <div className={`rounded-2xl border px-4 py-4 text-center font-semibold ${good ? "border-gold/60 text-gold bg-gold/10" : "border-line text-slate-300 bg-panel"}`}>{text}</div>;
}
