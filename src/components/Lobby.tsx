import { useMemo, useState } from "react";
import { useMutation } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import type { Franchise, RoomData } from "../lib/types";
import { formatLakhs, ROLE_LABEL } from "../../shared/rules";
import { POOL_ORDER } from "../../shared/players";
import { Crest, Pill, flag } from "./ui";
import Footer from "./Footer";

const COLOURS = ["#2563eb", "#eab308", "#dc2626", "#7c3aed", "#0ea5e9", "#f97316", "#ec4899", "#94a3b8", "#14b8a6", "#65a30d", "#f43f5e", "#a16207"];

function useAct() {
  const [err, setErr] = useState("");
  const run = async (p: Promise<unknown>) => {
    setErr("");
    try {
      await p;
    } catch (e) {
      setErr((e instanceof Error ? e.message : String(e)).replace(/^.*Uncaught Error: /, "").split("\n")[0]);
    }
  };
  return { err, run };
}

export default function Lobby({ data, token }: { data: RoomData; token: string }) {
  const { room, franchises, players, isHost, myFranchiseId } = data;
  const { err, run } = useAct();
  const start = useMutation(api.rooms.start);
  const addSeat = useMutation(api.rooms.addSeat);
  const [copied, setCopied] = useState(false);

  const link = `${location.origin}/r/${room.code}`;
  async function share() {
    try {
      if (navigator.share) await navigator.share({ title: "Join my cricket auction", url: link });
      else {
        await navigator.clipboard.writeText(link);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }
    } catch {
      /* cancelled */
    }
  }

  const included = players.filter((p) => p.included).length;

  return (
    <div className="min-h-full flex flex-col">
      <main className="flex-1 w-full max-w-3xl mx-auto px-4 pt-6 pb-32">
        <header className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs uppercase tracking-wider text-slate-400">Auction lobby</p>
            <h1 className="text-2xl font-extrabold">
              Room <span className="font-mono tracking-widest text-gold">{room.code}</span>
            </h1>
          </div>
          <button onClick={share} className="rounded-xl bg-panel-2 border border-line px-4 py-2.5 text-sm font-semibold shrink-0">
            {copied ? "Link copied" : "Invite friends"}
          </button>
        </header>

        <section className="mt-6">
          <div className="flex items-center justify-between mb-2">
            <h2 className="font-semibold">Franchises ({franchises.length})</h2>
            {isHost && franchises.length < 10 && (
              <button onClick={() => run(addSeat({ token, roomId: room._id }))} className="text-sm text-gold font-semibold">
                + Add seat
              </button>
            )}
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {franchises.map((f) => (
              <SeatCard key={f._id} f={f} token={token} mine={f._id === myFranchiseId} isHost={isHost} canRemove={franchises.length > 2} run={run} />
            ))}
          </div>
        </section>

        <ConfigPanel data={data} token={token} run={run} />
        <PoolPanel data={data} token={token} run={run} />
        {err && <p className="mt-4 text-rose-400 text-sm">{err}</p>}
      </main>

      <div className="fixed bottom-0 inset-x-0 bg-hall/95 backdrop-blur border-t border-line px-4 pt-3 pb-safe">
        <div className="max-w-3xl mx-auto flex items-center gap-3">
          <div className="text-xs text-slate-400 flex-1">
            {included} players · {franchises.filter((f) => f.ownerGuestId).length} humans ·{" "}
            {franchises.filter((f) => !f.ownerGuestId).length} AI
            {!myFranchiseId && <div className="text-amber-300">Claim a seat to bid, or just watch.</div>}
          </div>
          {isHost ? (
            <button
              onClick={() => run(start({ token, roomId: room._id }))}
              className="rounded-xl bg-gold text-slate-950 font-bold px-6 py-3.5 text-lg active:scale-[.98]"
            >
              Start auction
            </button>
          ) : (
            <span className="text-sm text-slate-300">Waiting for host…</span>
          )}
        </div>
      </div>
      <Footer />
    </div>
  );
}

function SeatCard({
  f,
  token,
  mine,
  isHost,
  canRemove,
  run,
}: {
  f: Franchise;
  token: string;
  mine: boolean;
  isHost: boolean;
  canRemove: boolean;
  run: (p: Promise<unknown>) => Promise<void>;
}) {
  const claim = useMutation(api.rooms.claimSeat);
  const leave = useMutation(api.rooms.leaveSeat);
  const update = useMutation(api.rooms.updateSeat);
  const setBot = useMutation(api.rooms.setBot);
  const remove = useMutation(api.rooms.removeSeat);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(f.name);
  const canEdit = mine || isHost;

  return (
    <div className={`rounded-2xl border p-3 bg-panel ${mine ? "border-gold" : "border-line"}`}>
      <div className="flex items-center gap-3">
        <Crest f={f} size={42} />
        <div className="min-w-0 flex-1">
          {editing ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                run(update({ token, franchiseId: f._id, name, colour: f.colour }));
                setEditing(false);
              }}
            >
              <input
                autoFocus
                value={name}
                maxLength={28}
                onChange={(e) => setName(e.target.value)}
                onBlur={() => {
                  run(update({ token, franchiseId: f._id, name, colour: f.colour }));
                  setEditing(false);
                }}
                className="w-full bg-panel-2 rounded-lg px-2 py-1 outline-none border border-line"
              />
            </form>
          ) : (
            <button className="font-semibold truncate text-left w-full" onClick={() => canEdit && (setName(f.name), setEditing(true))}>
              {f.name} {canEdit && <span className="text-slate-500 text-xs">✎</span>}
            </button>
          )}
          <div className="text-xs text-slate-400 truncate">
            {f.ownerName ? (
              <>👤 {f.ownerName}{mine && " (you)"}</>
            ) : f.isBot ? (
              <>🤖 AI · {f.persona} — {f.tagline}</>
            ) : (
              "Empty — becomes AI at start"
            )}
          </div>
        </div>
        <div className="flex flex-col gap-1 items-end shrink-0">
          {mine ? (
            <button onClick={() => run(leave({ token, franchiseId: f._id }))} className="text-xs text-slate-400 underline">
              Leave
            </button>
          ) : !f.ownerGuestId ? (
            <button onClick={() => run(claim({ token, franchiseId: f._id }))} className="rounded-lg bg-gold/15 text-gold text-sm font-semibold px-3 py-1.5">
              Take seat
            </button>
          ) : null}
          {isHost && !f.ownerGuestId && (
            <div className="flex gap-2">
              <button onClick={() => run(setBot({ token, franchiseId: f._id, isBot: !f.isBot }))} className="text-[11px] text-slate-400 underline">
                {f.isBot ? "Make empty" : "Make AI"}
              </button>
              {canRemove && (
                <button onClick={() => run(remove({ token, franchiseId: f._id }))} className="text-[11px] text-rose-400 underline">
                  Remove
                </button>
              )}
            </div>
          )}
        </div>
      </div>
      {canEdit && (
        <div className="mt-3 flex gap-1.5 flex-wrap">
          {COLOURS.map((c) => (
            <button
              key={c}
              aria-label={`Colour ${c}`}
              onClick={() => run(update({ token, franchiseId: f._id, name: f.name, colour: c }))}
              className={`w-6 h-6 rounded-full ${c === f.colour ? "ring-2 ring-white" : ""}`}
              style={{ background: c }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function ConfigPanel({ data, token, run }: { data: RoomData; token: string; run: (p: Promise<unknown>) => Promise<void> }) {
  const { room, isHost } = data;
  const c = room.config;
  const save = useMutation(api.rooms.updateConfig);
  const set = (patch: Partial<typeof c>) => run(save({ token, roomId: room._id, config: { ...c, ...patch } }));

  const rows: { label: string; value: string; dec: () => void; inc: () => void }[] = [
    { label: "Purse", value: formatLakhs(c.purse), dec: () => set({ purse: c.purse - 1000 }), inc: () => set({ purse: c.purse + 1000 }) },
    { label: "Squad min", value: String(c.squadMin), dec: () => set({ squadMin: c.squadMin - 1 }), inc: () => set({ squadMin: c.squadMin + 1 }) },
    { label: "Squad max", value: String(c.squadMax), dec: () => set({ squadMax: c.squadMax - 1 }), inc: () => set({ squadMax: c.squadMax + 1 }) },
    { label: "Overseas cap", value: String(c.overseasCap), dec: () => set({ overseasCap: c.overseasCap - 1 }), inc: () => set({ overseasCap: c.overseasCap + 1 }) },
    { label: "Entry window", value: `${c.entrySec}s`, dec: () => set({ entrySec: c.entrySec - 1 }), inc: () => set({ entrySec: c.entrySec + 1 }) },
    { label: "Duel turn", value: `${c.turnSec}s`, dec: () => set({ turnSec: c.turnSec - 1 }), inc: () => set({ turnSec: c.turnSec + 1 }) },
  ];

  return (
    <section className="mt-6 rounded-2xl bg-panel border border-line p-4">
      <h2 className="font-semibold mb-3">Rules {!isHost && <span className="text-xs text-slate-500 font-normal">(host sets these)</span>}</h2>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {rows.map((r) => (
          <div key={r.label} className="rounded-xl bg-panel-2 px-3 py-2">
            <div className="text-[11px] uppercase tracking-wide text-slate-400">{r.label}</div>
            <div className="flex items-center justify-between mt-1">
              {isHost && <button className="w-8 h-8 rounded-lg bg-black/30" onClick={r.dec} aria-label={`Decrease ${r.label}`}>−</button>}
              <span className="font-bold tabular">{r.value}</span>
              {isHost && <button className="w-8 h-8 rounded-lg bg-black/30" onClick={r.inc} aria-label={`Increase ${r.label}`}>+</button>}
            </div>
          </div>
        ))}
      </div>
      <label className="mt-3 flex items-center gap-2 text-sm text-slate-300">
        <input type="checkbox" disabled={!isHost} checked={c.allowReentry} onChange={(e) => set({ allowReentry: e.target.checked })} />
        Teams that drop out can re-enter the bidding
      </label>
      <p className="text-xs text-slate-500 mt-2">
        Ladder: +5L to ₹1cr, +10L to ₹2cr, +20L to ₹5cr, +25L above. Squad min is lowered automatically if the pool is too small.
      </p>
    </section>
  );
}

function PoolPanel({ data, token, run }: { data: RoomData; token: string; run: (p: Promise<unknown>) => Promise<void> }) {
  const { room, players, isHost } = data;
  const setIncluded = useMutation(api.rooms.setIncluded);
  const [open, setOpen] = useState<string | null>(null);
  const byPool = useMemo(() => POOL_ORDER.map((pool) => ({ pool, list: players.filter((p) => p.pool === pool) })), [players]);
  const toggle = (ids: Id<"roomPlayers">[], included: boolean) => run(setIncluded({ token, roomId: room._id, playerIds: ids, included }));

  return (
    <section className="mt-6 rounded-2xl bg-panel border border-line p-4">
      <h2 className="font-semibold">Player pool</h2>
      <p className="text-xs text-slate-500 mb-3">Starter catalog of {players.length} players. More players and real stats are coming.</p>
      <div className="divide-y divide-line">
        {byPool.map(({ pool, list }) => {
          const inc = list.filter((p) => p.included).length;
          return (
            <div key={pool} className="py-2">
              <div className="flex items-center gap-2">
                <button className="flex-1 text-left font-medium" onClick={() => setOpen(open === pool ? null : pool)}>
                  {open === pool ? "▾" : "▸"} {pool} <span className="text-slate-400 text-sm">{inc}/{list.length}</span>
                </button>
                {isHost && (
                  <button className="text-xs text-gold" onClick={() => toggle(list.map((p) => p._id), inc < list.length)}>
                    {inc < list.length ? "Add all" : "Remove all"}
                  </button>
                )}
              </div>
              {open === pool && (
                <ul className="mt-2 grid sm:grid-cols-2 gap-1.5">
                  {list.map((p) => (
                    <li key={p._id}>
                      <button
                        disabled={!isHost}
                        onClick={() => toggle([p._id], !p.included)}
                        className={`w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm ${p.included ? "bg-panel-2" : "bg-transparent opacity-40 line-through"}`}
                      >
                        <span>{flag(p.country)}</span>
                        <span className="flex-1 truncate">{p.name}</span>
                        <Pill>{ROLE_LABEL[p.role]}</Pill>
                        <span className="text-xs text-slate-400 tabular">{formatLakhs(p.base)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
