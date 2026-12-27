import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation } from "convex/react";
import { api } from "../../convex/_generated/api";
import { useGuest } from "../lib/identity";
import { unlock } from "../lib/sound";
import Footer from "../components/Footer";

export default function Home() {
  const nav = useNavigate();
  const { token, name, setName } = useGuest();
  const [draft, setDraft] = useState(name);
  const [seats, setSeats] = useState(4);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const create = useMutation(api.rooms.create);
  const upsert = useMutation(api.guests.upsert);

  const named = draft.trim().length > 0;
  const commitName = () => {
    if (draft.trim() && draft.trim() !== name) setName(draft);
  };

  async function onCreate() {
    if (!named) return setErr("Pick a display name first");
    unlock();
    setBusy(true);
    setErr("");
    try {
      commitName();
      // Make sure the guest record exists before creating the room.
      await upsert({ token, name: draft.trim() });
      const c = await create({ token, seats });
      nav(`/r/${c}`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  function onJoin(e: React.FormEvent) {
    e.preventDefault();
    if (!named) return setErr("Pick a display name first");
    const c = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (c.length !== 6) return setErr("Room codes are 6 characters");
    unlock();
    commitName();
    nav(`/r/${c}`);
  }

  return (
    <div className="min-h-full flex flex-col">
      <main className="flex-1 w-full max-w-md mx-auto px-4 pt-10 pb-6">
        <div className="text-center mb-8">
          <div className="text-5xl mb-2">🏏</div>
          <h1 className="text-3xl font-extrabold tracking-tight">
            Paddle <span className="text-gold">Up</span>
          </h1>
          <p className="text-slate-400 mt-2 text-sm">
            A free cricket auction room. Invite friends, run a franchise, raise your paddle. Empty seats are filled by AI
            owners.
          </p>
        </div>

        <label className="block text-xs uppercase tracking-wider text-slate-400 mb-1">Your name</label>
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commitName}
          maxLength={24}
          placeholder="e.g. Ayan"
          className="w-full rounded-xl bg-panel border border-line px-4 py-3 text-lg outline-none focus:border-gold"
        />

        <section className="mt-6 rounded-2xl bg-panel border border-line p-4">
          <h2 className="font-semibold">Start a new auction</h2>
          <div className="mt-3 flex items-center justify-between">
            <span className="text-sm text-slate-300">Franchises</span>
            <div className="flex items-center gap-2">
              <button
                className="w-10 h-10 rounded-lg bg-panel-2 text-xl"
                onClick={() => setSeats((s) => Math.max(2, s - 1))}
                aria-label="Fewer franchises"
              >
                −
              </button>
              <span className="w-8 text-center text-xl font-bold tabular">{seats}</span>
              <button
                className="w-10 h-10 rounded-lg bg-panel-2 text-xl"
                onClick={() => setSeats((s) => Math.min(10, s + 1))}
                aria-label="More franchises"
              >
                +
              </button>
            </div>
          </div>
          <p className="text-xs text-slate-500 mt-2">You take one seat; the rest start as AI owners until friends claim them.</p>
          <button
            disabled={busy}
            onClick={onCreate}
            className="mt-4 w-full rounded-xl bg-gold text-slate-950 font-bold py-3.5 text-lg active:scale-[.98] disabled:opacity-60"
          >
            {busy ? "Creating…" : "Create room"}
          </button>
        </section>

        <form onSubmit={onJoin} className="mt-4 rounded-2xl bg-panel border border-line p-4">
          <h2 className="font-semibold">Join with a code</h2>
          <div className="mt-3 flex gap-2">
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              maxLength={6}
              placeholder="ABC123"
              autoCapitalize="characters"
              className="flex-1 min-w-0 rounded-xl bg-panel-2 border border-line px-4 py-3 text-lg tracking-[.3em] font-mono outline-none focus:border-gold"
            />
            <button className="rounded-xl bg-panel-2 border border-line px-5 font-semibold">Join</button>
          </div>
        </form>

        {err && <p className="mt-4 text-center text-rose-400 text-sm">{err}</p>}
      </main>
      <Footer />
    </div>
  );
}
