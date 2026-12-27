import type { Franchise } from "../lib/types";

export function Crest({ f, size = 36 }: { f: Pick<Franchise, "short" | "colour">; size?: number }) {
  return (
    <div
      className="rounded-full grid place-items-center font-extrabold text-white shrink-0 ring-2 ring-black/30"
      style={{ background: f.colour, width: size, height: size, fontSize: size * 0.32 }}
    >
      {f.short}
    </div>
  );
}

const FLAGS: Record<string, string> = {
  IND: "🇮🇳", AUS: "🇦🇺", ENG: "🏴󠁧󠁢󠁥󠁮󠁧󠁿", SA: "🇿🇦", NZ: "🇳🇿", WI: "🌴", AFG: "🇦🇫", SL: "🇱🇰", PAK: "🇵🇰", BAN: "🇧🇩",
};
export const flag = (c: string) => FLAGS[c] ?? "🏳️";

export function Pill({ children, tone = "slate" }: { children: React.ReactNode; tone?: "slate" | "gold" | "sky" | "rose" | "emerald" }) {
  const t = {
    slate: "bg-slate-700/50 text-slate-200",
    gold: "bg-gold/15 text-gold",
    sky: "bg-sky-500/15 text-sky-300",
    rose: "bg-rose-500/15 text-rose-300",
    emerald: "bg-emerald-500/15 text-emerald-300",
  }[tone];
  return <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${t}`}>{children}</span>;
}
