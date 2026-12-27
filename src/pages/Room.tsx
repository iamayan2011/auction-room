import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useConvexConnectionState, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { useGuest } from "../lib/identity";
import { unlock } from "../lib/sound";
import Lobby from "../components/Lobby";
import Auction from "../components/Auction";
import Results from "../components/Results";

export default function Room() {
  const { code = "" } = useParams();
  const guest = useGuest();
  const data = useQuery(api.rooms.get, { code: code.toUpperCase(), token: guest.token });
  const conn = useConvexConnectionState();

  if (!guest.name) return <NamePrompt onName={guest.setName} />;
  if (data === undefined) return <Center>Loading room…</Center>;
  if (data === null)
    return (
      <Center>
        <p>No room called {code.toUpperCase()}.</p>
        <Link to="/" className="mt-4 inline-block text-gold underline">
          Back home
        </Link>
      </Center>
    );

  return (
    <>
      {!conn.isWebSocketConnected && conn.hasEverConnected && (
        <div className="fixed top-0 inset-x-0 z-50 bg-amber-500 text-slate-950 text-center text-sm font-semibold py-1">
          Reconnecting…
        </div>
      )}
      {data.room.status === "lobby" ? (
        <Lobby data={data} token={guest.token} />
      ) : data.room.status === "done" ? (
        <Results data={data} />
      ) : (
        <Auction data={data} token={guest.token} online={conn.isWebSocketConnected} />
      )}
    </>
  );
}

function Center({ children }: { children: React.ReactNode }) {
  return <div className="min-h-full grid place-items-center p-6 text-center text-slate-300">{children}</div>;
}

function NamePrompt({ onName }: { onName: (n: string) => void }) {
  const [v, setV] = useState("");
  return (
    <Center>
      <form
        className="w-full max-w-sm"
        onSubmit={(e) => {
          e.preventDefault();
          if (v.trim()) {
            unlock();
            onName(v);
          }
        }}
      >
        <div className="text-4xl mb-3">🏏</div>
        <h1 className="text-xl font-bold mb-1">You're invited to an auction</h1>
        <p className="text-slate-400 text-sm mb-4">Pick a display name to enter the hall.</p>
        <input
          autoFocus
          value={v}
          onChange={(e) => setV(e.target.value)}
          maxLength={24}
          placeholder="Your name"
          className="w-full rounded-xl bg-panel border border-line px-4 py-3 text-lg outline-none focus:border-gold"
        />
        <button className="mt-3 w-full rounded-xl bg-gold text-slate-950 font-bold py-3.5">Enter the hall</button>
      </form>
    </Center>
  );
}
