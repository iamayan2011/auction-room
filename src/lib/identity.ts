import { useEffect, useState } from "react";
import { useMutation } from "convex/react";
import { api } from "../../convex/_generated/api";

const TOKEN_KEY = "paddleup.token";
const NAME_KEY = "paddleup.name";

function safeGet(k: string) {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}
function safeSet(k: string, v: string) {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* private mode: identity lasts for this tab only */
  }
}

let memToken: string | null = null;
export function getToken(): string {
  const stored = safeGet(TOKEN_KEY) ?? memToken;
  if (stored) return stored;
  const t = crypto.randomUUID() + crypto.randomUUID().slice(0, 8);
  memToken = t;
  safeSet(TOKEN_KEY, t);
  return t;
}

export const getName = () => safeGet(NAME_KEY) ?? "";

/** Registers the guest with the server once a name is known. */
export function useGuest() {
  const token = getToken();
  const [name, setNameState] = useState(getName());
  const [ready, setReady] = useState(false);
  const upsert = useMutation(api.guests.upsert);

  useEffect(() => {
    if (!name) return;
    let live = true;
    upsert({ token, name }).then(() => live && setReady(true));
    return () => {
      live = false;
    };
  }, [name, token, upsert]);

  const setName = (n: string) => {
    const clean = n.trim().slice(0, 24);
    safeSet(NAME_KEY, clean);
    setNameState(clean);
  };
  return { token, name, setName, ready: ready && !!name };
}
