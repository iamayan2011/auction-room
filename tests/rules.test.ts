import { describe, expect, it } from "vitest";
import * as R from "../shared/rules";
import { CATALOG } from "../shared/players";

const cfg = R.DEFAULT_CONFIG;
const team = (o: Partial<R.FranchiseState> = {}): R.FranchiseState => ({
  purse: cfg.purse, squadCount: 0, overseasCount: 0, roleCounts: R.emptyRoleCounts(), ...o,
});

describe("ladder", () => {
  it("steps by band", () => {
    expect(R.nextAmount(undefined, 200)).toBe(200);
    expect(R.nextAmount(95, 20)).toBe(100);
    expect(R.nextAmount(100, 20)).toBe(110);
    expect(R.nextAmount(190, 20)).toBe(200);
    expect(R.nextAmount(200, 20)).toBe(220);
    expect(R.nextAmount(480, 20)).toBe(500);
    expect(R.nextAmount(500, 20)).toBe(525);
  });
  it("snaps to reachable amounts", () => {
    expect(R.snapToLadder(0, 75)).toBe(75);
    expect(R.snapToLadder(103, 20)).toBe(110);
  });
  it("formats money", () => {
    expect(R.formatLakhs(75)).toBe("₹75L");
    expect(R.formatLakhs(1425)).toBe("₹14.25cr");
    expect(R.formatLakhs(950)).toBe("₹9.5cr");
    expect(R.formatLakhs(200)).toBe("₹2cr");
  });
});

describe("eligibility", () => {
  it("keeps a reserve for mandatory slots", () => {
    // squadMin 11, has 0: after this buy needs 10 more at 20L each = 200L reserve.
    expect(R.reserve(team(), cfg)).toBe(200);
    expect(R.canBid(team(), { overseas: false }, cfg.purse - 199, cfg)).toBe("PURSE");
    expect(R.canBid(team(), { overseas: false }, cfg.purse - 200, cfg)).toBeNull();
  });
  it("respects squad and overseas caps", () => {
    expect(R.canBid(team({ squadCount: cfg.squadMax }), { overseas: false }, 20, cfg)).toBe("SQUAD_FULL");
    expect(R.canBid(team({ overseasCount: cfg.overseasCap }), { overseas: true }, 20, cfg)).toBe("OVERSEAS_CAP");
    expect(R.canBid(team({ overseasCount: cfg.overseasCap }), { overseas: false }, 20, cfg)).toBeNull();
  });
});

describe("valuation and bots", () => {
  const market = R.roomMarket([team(), team(), team(), team()], CATALOG, cfg);
  it("prices stars above fringe players", () => {
    const star = CATALOG.find((p) => p.name === "Jasprit Bumrah")!;
    const fringe = CATALOG.find((p) => p.name === "Priyansh Arya")!;
    expect(R.fairPrice(star, market, cfg).fair).toBeGreaterThan(R.fairPrice(fringe, market, cfg).fair * 5);
    const fp = R.fairPrice(star, market, cfg);
    expect(fp.low).toBeLessThanOrEqual(fp.fair);
    expect(fp.high).toBeGreaterThanOrEqual(fp.fair);
  });
  it("never lets a bot exceed its max bid", () => {
    for (const profile of R.BOT_PROFILES) {
      for (const player of CATALOG) {
        const f = team({ purse: 300, squadCount: 5 });
        const { limit } = R.botLimit({ franchise: f, profile, player, market, cfg, progress: 0.5, playersLeft: 30, seed: profile.persona + player.key });
        expect(limit).toBeLessThanOrEqual(R.maxBid(f, cfg));
      }
    }
  });
  it("gives different personas different appetites", () => {
    const spinner = CATALOG.find((p) => p.name === "Kuldeep Yadav")!;
    const spinDoc = R.BOT_PROFILES.find((b) => b.persona === "Spin Doctor")!;
    const moneyball = R.BOT_PROFILES.find((b) => b.persona === "Moneyball")!;
    const args = { franchise: team(), player: spinner, market, cfg, progress: 0.5, playersLeft: 40, seed: "x" };
    expect(R.botLimit({ ...args, profile: spinDoc }).limit).toBeGreaterThan(R.botLimit({ ...args, profile: moneyball }).limit);
  });
});
