import { useEffect, useRef, useState } from "react";
import { useMutation } from "convex/react";
import { api } from "../../convex/_generated/api";

/** offset = serverNow - localNow, from the lowest-RTT of five samples. */
export function useServerOffset() {
  const now = useMutation(api.sync.now);
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    let live = true;
    (async () => {
      let best = { rtt: Infinity, off: 0 };
      for (let i = 0; i < 5; i++) {
        const sent = Date.now();
        try {
          const server = await now({});
          const rtt = Date.now() - sent;
          if (rtt < best.rtt) best = { rtt, off: server - (sent + rtt / 2) };
        } catch {
          /* offline: try again on next mount */
        }
      }
      if (live && best.rtt < Infinity) setOffset(best.off);
    })();
    return () => {
      live = false;
    };
  }, [now]);
  return offset;
}

/** Milliseconds until `endsAt` on the server clock, refreshed ~10x a second. */
export function useCountdown(endsAt: number | undefined, offset: number) {
  const [left, setLeft] = useState(0);
  const raf = useRef<number>(0);
  useEffect(() => {
    if (!endsAt) return;
    const tick = () => setLeft(Math.max(0, endsAt - (Date.now() + offset)));
    tick();
    raf.current = window.setInterval(tick, 100);
    return () => clearInterval(raf.current);
  }, [endsAt, offset]);
  return left;
}
