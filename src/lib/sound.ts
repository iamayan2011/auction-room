// Auctioneer voice (Web Speech API) and tiny synthesized SFX (Web Audio).
// Browsers block audio until a user gesture, so `unlock()` runs on the first tap.

let ctx: AudioContext | null = null;
let muted = (() => {
  try {
    return localStorage.getItem("paddleup.muted") === "1";
  } catch {
    return false;
  }
})();

export const isMuted = () => muted;
export function setMuted(m: boolean) {
  muted = m;
  try {
    localStorage.setItem("paddleup.muted", m ? "1" : "0");
  } catch {
    /* ignore */
  }
  if (m) window.speechSynthesis?.cancel();
}

export function unlock() {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
    // Prime speech synthesis inside the gesture (needed on iOS).
    const u = new SpeechSynthesisUtterance("");
    window.speechSynthesis?.speak(u);
  } catch {
    /* no audio support */
  }
}

function tone(freq: number, dur: number, type: OscillatorType = "sine", gain = 0.15, slideTo?: number) {
  if (muted || !ctx) return;
  const t = ctx.currentTime;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + dur);
}

export const sfx = {
  paddle: () => tone(520, 0.09, "triangle", 0.12, 880),
  tick: () => tone(1200, 0.04, "square", 0.04),
  heartbeat: () => {
    tone(70, 0.12, "sine", 0.35);
    setTimeout(() => tone(60, 0.14, "sine", 0.3), 160);
  },
  gavel: () => {
    tone(180, 0.18, "square", 0.25, 60);
    setTimeout(() => tone(140, 0.25, "square", 0.22, 50), 120);
  },
  thud: () => tone(90, 0.3, "sine", 0.3, 40),
  reject: () => tone(220, 0.15, "sawtooth", 0.06, 140),
};

let voice: SpeechSynthesisVoice | null = null;
function pickVoice() {
  const vs = window.speechSynthesis?.getVoices() ?? [];
  voice =
    vs.find((v) => /en[-_]IN/i.test(v.lang)) ??
    vs.find((v) => /en[-_]GB/i.test(v.lang)) ??
    vs.find((v) => /^en/i.test(v.lang)) ??
    null;
}
if (typeof window !== "undefined" && window.speechSynthesis) {
  pickVoice();
  window.speechSynthesis.onvoiceschanged = pickVoice;
}

/** Speak a line. `interrupt` cuts off the previous call (used for rapid bids). */
export function say(text: string, interrupt = true) {
  if (muted || !window.speechSynthesis) return;
  if (interrupt) window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  if (voice) u.voice = voice;
  u.rate = 1.08;
  u.pitch = 0.95;
  window.speechSynthesis.speak(u);
}

/** "₹14.5cr" → "14.5 crore", "₹75L" → "75 lakh". */
export function spoken(lakhs: number) {
  if (lakhs >= 100) {
    const cr = lakhs / 100;
    return `${Number.isInteger(cr) ? cr : cr.toFixed(2).replace(/0+$/, "")} crore`;
  }
  return `${lakhs} lakh`;
}

export function buzz(ms = 25) {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* ignore */
  }
}
