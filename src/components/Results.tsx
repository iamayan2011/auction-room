import { Link } from "react-router-dom";
import type { RoomData } from "../lib/types";
import { formatLakhs, ROLE_LABEL, ROLES } from "../../shared/rules";
import { Crest, flag } from "./ui";
import Footer from "./Footer";

export default function Results({ data }: { data: RoomData }) {
  const { room, franchises, players, myFranchiseId } = data;
  const sold = players.filter((p) => p.status === "sold");
  const top = [...sold].sort((a, b) => (b.soldPrice ?? 0) - (a.soldPrice ?? 0))[0];
  const topBuyer = top && franchises.find((f) => f._id === top.soldTo);
  const unsold = players.filter((p) => p.status === "unsold");

  return (
    <div className="min-h-full flex flex-col">
      <main className="flex-1 w-full max-w-5xl mx-auto px-4 pt-8 pb-8">
        <p className="text-xs uppercase tracking-wider text-slate-400">Room {room.code}</p>
        <h1 className="text-3xl font-extrabold">The hammer has fallen 🔨</h1>
        <p className="text-slate-400 mt-1 text-sm">
          {sold.length} sold · {unsold.length} unsold
          {top && topBuyer && (
            <>
              {" "}
              · Biggest buy: <span className="text-gold font-semibold">{top.name}</span> to {topBuyer.short} for {formatLakhs(top.soldPrice ?? 0)}
            </>
          )}
        </p>

        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {franchises.map((f) => {
            const squad = sold.filter((p) => p.soldTo === f._id).sort((a, b) => (b.soldPrice ?? 0) - (a.soldPrice ?? 0));
            const spent = room.config.purse - f.purse;
            return (
              <section key={f._id} className={`rounded-2xl bg-panel border p-4 ${f._id === myFranchiseId ? "border-gold" : "border-line"}`}>
                <div className="flex items-center gap-3">
                  <Crest f={f} size={40} />
                  <div className="min-w-0">
                    <h2 className="font-bold truncate">{f.name}</h2>
                    <p className="text-xs text-slate-400">{f.ownerName ? `👤 ${f.ownerName}` : `🤖 ${f.persona ?? "AI"}`}</p>
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
                  <Stat label="Players" value={String(squad.length)} />
                  <Stat label="Spent" value={formatLakhs(spent)} />
                  <Stat label="Left" value={formatLakhs(f.purse)} />
                </div>
                <div className="mt-2 flex gap-1.5 flex-wrap text-[11px] text-slate-300">
                  {ROLES.map((r) => (
                    <span key={r} className="rounded-full bg-panel-2 px-2 py-0.5">
                      {ROLE_LABEL[r]} {f.roleCounts[r]}
                    </span>
                  ))}
                  <span className="rounded-full bg-panel-2 px-2 py-0.5">✈ {f.overseasCount}</span>
                </div>
                <ul className="mt-3 space-y-1">
                  {squad.map((p) => (
                    <li key={p._id} className="flex items-center gap-2 text-sm">
                      <span>{flag(p.country)}</span>
                      <span className="flex-1 truncate">{p.name}</span>
                      <span className="text-[11px] text-slate-500">{p.role}</span>
                      <span className="tabular font-semibold w-16 text-right">{formatLakhs(p.soldPrice ?? 0)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
        <div className="mt-8 text-center">
          <Link to="/" className="inline-block rounded-xl bg-gold text-slate-950 font-bold px-6 py-3">
            Run another auction
          </Link>
        </div>
      </main>
      <Footer />
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-panel-2 py-2">
      <div className="text-slate-400">{label}</div>
      <div className="font-bold tabular text-sm">{value}</div>
    </div>
  );
}
