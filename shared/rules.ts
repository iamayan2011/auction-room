// Pure auction rules shared by Convex functions, the UI and the bots.
// All money is integer lakhs (₹1cr = 100L). No floats are ever stored.

export type Role = "BAT" | "WK" | "AR" | "BOWL";
export type BowlType = "pace" | "spin" | "none";

export const ROLES: Role[] = ["BAT", "WK", "AR", "BOWL"];
export const ROLE_LABEL: Record<Role, string> = {
  BAT: "Batter",
  WK: "Wicketkeeper",
  AR: "All-rounder",
  BOWL: "Bowler",
};

export type RoleCounts = Record<Role, number>;
export const emptyRoleCounts = (): RoleCounts => ({ BAT: 0, WK: 0, AR: 0, BOWL: 0 });

export interface AuctionConfig {
  purse: number; // lakhs
  squadMin: number;
  squadMax: number;
  overseasCap: number;
  entrySec: number;
  turnSec: number;
  introSec: number;
  soldSec: number;
  allowReentry: boolean;
  minBase: number; // smallest base price, used for the purse reserve
}

export const DEFAULT_CONFIG: AuctionConfig = {
  purse: 10000, // ₹100cr
  squadMin: 11,
  squadMax: 15,
  overseasCap: 6,
  entrySec: 15,
  turnSec: 10,
  introSec: 4,
  soldSec: 3,
  allowReentry: true,
  minBase: 20,
};

export interface FranchiseState {
  purse: number;
  squadCount: number;
  overseasCount: number;
  roleCounts: RoleCounts;
}

export interface PlayerInfo {
  key: string;
  name: string;
  country: string;
  role: Role;
  bowl: BowlType;
  overseas: boolean;
  base: number; // lakhs
  rating: number; // 0-100, hand-estimated in v0.1
}

// ---------- money ----------

/** Increment ladder: +5L to ₹1cr, +10L to ₹2cr, +20L to ₹5cr, +25L above. */
export function increment(current: number): number {
  if (current < 100) return 5;
  if (current < 200) return 10;
  if (current < 500) return 20;
  return 25;
}

/** The only amount a bid may name: base price for the first bid, else one step up. */
export function nextAmount(currentBid: number | undefined, base: number): number {
  return currentBid === undefined ? base : currentBid + increment(currentBid);
}

/** Round a free-form price to a value the ladder can actually reach (at or above base). */
export function snapToLadder(amount: number, base: number): number {
  let a = base;
  while (a < amount) a += increment(a);
  return a;
}

export function formatLakhs(l: number): string {
  if (l >= 100) {
    const cr = l / 100;
    return `₹${Number.isInteger(cr) ? cr : cr.toFixed(2).replace(/0+$/, "")}cr`;
  }
  return `₹${l}L`;
}

// ---------- eligibility ----------

/** Money a franchise must keep back to fill its remaining mandatory slots. */
export function reserve(f: FranchiseState, cfg: AuctionConfig): number {
  const stillNeededAfterThis = Math.max(0, cfg.squadMin - f.squadCount - 1);
  return stillNeededAfterThis * cfg.minBase;
}

export function maxBid(f: FranchiseState, cfg: AuctionConfig): number {
  return f.purse - reserve(f, cfg);
}

export type BidBlock = "SQUAD_FULL" | "OVERSEAS_CAP" | "PURSE";

export function canBid(
  f: FranchiseState,
  p: Pick<PlayerInfo, "overseas">,
  amount: number,
  cfg: AuctionConfig,
): BidBlock | null {
  if (f.squadCount >= cfg.squadMax) return "SQUAD_FULL";
  if (p.overseas && f.overseasCount >= cfg.overseasCap) return "OVERSEAS_CAP";
  if (amount > maxBid(f, cfg)) return "PURSE";
  return null;
}

export const BLOCK_LABEL: Record<string, string> = {
  SQUAD_FULL: "Squad full",
  OVERSEAS_CAP: "Overseas slots full",
  PURSE: "Purse reserve",
  CLOSED: "Bidding closed",
  LEADING: "You lead",
  DUEL_FULL: "Duel in progress",
  REENTRY_OFF: "Re-entry is off",
  STALE: "Someone got there first",
  PAUSED: "Auction paused",
  NOT_SEATED: "No seat",
};

// ---------- squad shape & valuation ----------

/** Target composition, scaled to the squad size. */
export function roleTargets(squadMax: number): RoleCounts {
  const scale = squadMax / 15;
  return {
    BAT: Math.max(1, Math.round(4 * scale)),
    WK: Math.max(1, Math.round(2 * scale)),
    AR: Math.max(1, Math.round(4 * scale)),
    BOWL: Math.max(1, Math.round(5 * scale)),
  };
}

/** Share of a purse a player of this rating is worth before room adjustments. */
export function ratingShare(rating: number): number {
  const x = Math.max(0, (rating - 50) / 50);
  return 0.002 + 0.11 * Math.pow(x, 3);
}

export interface RoomMarket {
  inflation: number; // purse left / value left, clamped
  scarcity: RoleCounts; // multiplier per role
}

export function roomMarket(
  franchises: FranchiseState[],
  remaining: Pick<PlayerInfo, "rating" | "role">[],
  cfg: AuctionConfig,
): RoomMarket {
  const purseLeft = franchises.reduce((s, f) => s + Math.max(0, f.purse), 0);
  const valueLeft = remaining.reduce((s, p) => s + ratingShare(p.rating) * cfg.purse, 0);
  const inflation = valueLeft > 0 ? clamp(purseLeft / valueLeft, 0.5, 3) : 1;

  const targets = roleTargets(cfg.squadMax);
  const scarcity = emptyRoleCounts();
  for (const r of ROLES) {
    const needed = franchises.reduce(
      (s, f) => s + (f.squadCount < cfg.squadMax ? Math.max(0, targets[r] - f.roleCounts[r]) : 0),
      0,
    );
    const left = remaining.filter((p) => p.role === r).length;
    scarcity[r] = left === 0 ? 1 : clamp(0.85 + (needed / left) * 0.3, 0.8, 1.4);
  }
  return { inflation, scarcity };
}

export function fairPrice(p: Pick<PlayerInfo, "rating" | "role" | "base">, m: RoomMarket, cfg: AuctionConfig) {
  const raw = ratingShare(p.rating) * cfg.purse * m.inflation * m.scarcity[p.role];
  const fair = snapToLadder(Math.round(raw), p.base);
  return {
    fair,
    low: snapToLadder(Math.round(fair * 0.85), p.base),
    high: snapToLadder(Math.round(fair * 1.15), p.base),
  };
}

// ---------- bots (AI v1, deterministic) ----------

export type SpendStyle = "front" | "balanced" | "saver";

export interface BotProfile {
  persona: string;
  tagline: string;
  aggression: number; // 0..1
  style: SpendStyle;
  roleBias: Partial<Record<Role, number>>;
  spinBias?: number;
  paceBias?: number;
  overseasBias?: number;
  ratingFocus?: number; // >1 values stars more, <1 hunts bargains
}

export const BOT_PROFILES: BotProfile[] = [
  { persona: "The Gambler", tagline: "Goes big on stars, early.", aggression: 0.9, style: "front", roleBias: {}, ratingFocus: 1.25 },
  { persona: "Moneyball", tagline: "Hunts value, never overpays.", aggression: 0.3, style: "saver", roleBias: {}, ratingFocus: 0.85 },
  { persona: "Spin Doctor", tagline: "Loves slow bowlers on turning tracks.", aggression: 0.6, style: "balanced", roleBias: {}, spinBias: 1.35 },
  { persona: "Pace Factory", tagline: "Wants express pace and death overs.", aggression: 0.65, style: "balanced", roleBias: { BOWL: 1.1 }, paceBias: 1.3 },
  { persona: "Home Loyalist", tagline: "Backs local talent first.", aggression: 0.55, style: "balanced", roleBias: {}, overseasBias: 0.75 },
  { persona: "Big Hitters", tagline: "Batting depth wins T20s.", aggression: 0.7, style: "front", roleBias: { BAT: 1.25, WK: 1.1 } },
  { persona: "All-round Army", tagline: "Two skills per player, always.", aggression: 0.6, style: "saver", roleBias: { AR: 1.35 } },
  { persona: "Global XI", tagline: "Overseas firepower first.", aggression: 0.7, style: "balanced", roleBias: {}, overseasBias: 1.3 },
];

/** Stable pseudo-random in [0,1) from a string, so a bot's mood for a player is repeatable. */
export function hash01(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

export interface BotContext {
  franchise: FranchiseState;
  profile: BotProfile;
  player: PlayerInfo;
  market: RoomMarket;
  cfg: AuctionConfig;
  progress: number; // 0..1 share of the pool already auctioned
  playersLeft: number; // including this one
  seed: string;
}

/** The most this bot will pay for this player right now, plus a reason line. */
export function botLimit(c: BotContext): { limit: number; reason: string } {
  const { franchise: f, profile: b, player: p, cfg } = c;
  const fp = fairPrice(p, c.market, cfg);
  // ratingFocus > 1 pays extra for stars and less for fringe players; < 1 the reverse.
  const focus = Math.pow(p.rating / 80, ((b.ratingFocus ?? 1) - 1) * 2);

  const targets = roleTargets(cfg.squadMax);
  const have = f.roleCounts[p.role];
  const fillsGap = have < targets[p.role];
  // Role balance: keen while the role is short, cooling fast once it is covered.
  let need = fillsGap ? 1.25 : have === targets[p.role] ? 0.45 : have === targets[p.role] + 1 ? 0.15 : 0;
  let why = fillsGap ? `needs a ${ROLE_LABEL[p.role].toLowerCase()}` : "role already covered";

  // Keep squad slots free for roles still missing (e.g. bowlers, who come up last).
  const openGaps = ROLES.reduce((s, r) => s + Math.max(0, targets[r] - f.roleCounts[r]), 0);
  const openSlots = cfg.squadMax - f.squadCount;
  if (!fillsGap && openSlots - 1 < openGaps) {
    need = 0;
    why = "saving squad slots for missing roles";
  }

  // Must still fill the minimum squad: urgency rises as the pool runs out.
  const mustFill = Math.max(0, cfg.squadMin - f.squadCount);
  if (mustFill > 0 && c.playersLeft <= mustFill * 2) {
    need = Math.max(need, 1.3);
    why = "running out of players to fill the squad";
  }

  // Budget pacing: spread the purse over the slots still to fill, so a bot never
  // blows its money on one pool and has nothing left for the bowlers at the end.
  const slotsToFill = Math.max(1, mustFill, openGaps) + (fillsGap ? 0 : 1);
  const perSlot = f.purse / slotsToFill;
  const paceCap = perSlot * (fillsGap ? 1.6 + b.aggression * 1.6 : 1);

  let bias = b.roleBias[p.role] ?? 1;
  if (p.bowl === "spin" && b.spinBias) bias *= b.spinBias;
  if (p.bowl === "pace" && b.paceBias) bias *= b.paceBias;
  if (p.overseas && b.overseasBias) bias *= b.overseasBias;

  const early = c.progress < 0.4;
  const style = b.style === "front" ? (early ? 1.15 : 0.9) : b.style === "saver" ? (early ? 0.85 : 1.15) : 1;
  const mood = 0.9 + hash01(c.seed) * 0.2;

  const raw = fp.fair * (0.75 + b.aggression * 0.5) * need * bias * style * mood * focus;
  const cap = maxBid(f, cfg);
  const limit = Math.round(Math.min(cap, raw, paceCap));
  if (limit === Math.round(paceCap) && raw > paceCap) why = `${why}, keeping money for later`;
  if (bias > 1.05) why = `${b.persona.toLowerCase()} pick, ${why}`;
  return { limit, reason: why };
}

export function clamp(x: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, x));
}
