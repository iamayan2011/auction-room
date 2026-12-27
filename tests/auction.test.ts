/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { convexTest } from "convex-test";
import schema from "../convex/schema";
import { api } from "../convex/_generated/api";

const modules = import.meta.glob("../convex/**/*.*s");

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const tokens = ["host-token-0000000000", "guest-token-111111111", "guest-token-222222222"];

async function setup(humans: number) {
  const t = convexTest(schema, modules);
  for (let i = 0; i < humans; i++) await t.mutation(api.guests.upsert, { token: tokens[i], name: `P${i}` });
  const code = await t.mutation(api.rooms.create, { token: tokens[0], seats: 4 });
  let room = (await t.query(api.rooms.get, { code, token: tokens[0] }))!;
  for (let i = 1; i < humans; i++) {
    await t.mutation(api.rooms.claimSeat, { token: tokens[i], franchiseId: room.franchises[i]._id });
  }
  room = (await t.query(api.rooms.get, { code, token: tokens[0] }))!;
  return { t, code, room };
}

async function lotOf(t: ReturnType<typeof convexTest>, roomId: any) {
  return (await t.query(api.lots.current, { roomId }))!;
}

describe("bidding core", () => {
  it("enforces duel rules and idempotency", async () => {
    const { t, room } = await setup(3);
    // Make the 4th seat empty-human-free: remove it so only humans act.
    await t.mutation(api.rooms.removeSeat, { token: tokens[0], franchiseId: room.franchises[3]._id });
    await t.mutation(api.rooms.start, { token: tokens[0], roomId: room.room._id });

    let d = await lotOf(t, room.room._id);
    expect(d.lot.status).toBe("intro");
    // Bidding during intro is closed.
    let r = await t.mutation(api.lots.bid, { token: tokens[0], lotId: d.lot._id, amount: d.nextAmount, clientBidId: "a0" });
    expect(r).toMatchObject({ status: "REJECTED", reason: "CLOSED" });

    vi.advanceTimersByTime(room.room.config.introSec * 1000 + 10);
    await t.finishInProgressScheduledFunctions();
    d = await lotOf(t, room.room._id);
    expect(d.lot.status).toBe("entry");

    r = await t.mutation(api.lots.bid, { token: tokens[0], lotId: d.lot._id, amount: d.nextAmount, clientBidId: "a1" });
    expect(r.status).toBe("ACCEPTED");
    // Retrying the same press does not bid twice.
    r = await t.mutation(api.lots.bid, { token: tokens[0], lotId: d.lot._id, amount: d.nextAmount, clientBidId: "a1" });
    expect(r).toMatchObject({ status: "ACCEPTED", idempotent: true });
    // Leader can't raise itself.
    d = await lotOf(t, room.room._id);
    r = await t.mutation(api.lots.bid, { token: tokens[0], lotId: d.lot._id, amount: d.nextAmount, clientBidId: "a2" });
    expect(r).toMatchObject({ reason: "LEADING" });
    // Stale amount rejected.
    r = await t.mutation(api.lots.bid, { token: tokens[1], lotId: d.lot._id, amount: d.nextAmount - 5, clientBidId: "b0" });
    expect(r).toMatchObject({ reason: "STALE" });
    // Second team forms a duel; third team is locked out.
    r = await t.mutation(api.lots.bid, { token: tokens[1], lotId: d.lot._id, amount: d.nextAmount, clientBidId: "b1" });
    expect(r.status).toBe("ACCEPTED");
    d = await lotOf(t, room.room._id);
    expect(d.lot.status).toBe("duel");
    r = await t.mutation(api.lots.bid, { token: tokens[2], lotId: d.lot._id, amount: d.nextAmount, clientBidId: "c1" });
    expect(r).toMatchObject({ reason: "DUEL_FULL" });

    // Chaser (team 0) times out: entry window opens, team 1 keeps the bid.
    vi.advanceTimersByTime(room.room.config.turnSec * 1000 + 10);
    await t.finishInProgressScheduledFunctions();
    d = await lotOf(t, room.room._id);
    expect(d.lot.status).toBe("entry");
    expect(d.lot.leaderId).toBe(room.franchises[1]._id);

    // Everyone else passes: early hammer.
    await t.mutation(api.lots.pass, { token: tokens[0], lotId: d.lot._id });
    await t.mutation(api.lots.pass, { token: tokens[2], lotId: d.lot._id });
    d = await lotOf(t, room.room._id);
    expect(d.lot.status).toBe("sold");
    const after = (await t.query(api.rooms.get, { code: room.room.code, token: tokens[0] }))!;
    const winner = after.franchises.find((f) => f._id === room.franchises[1]._id)!;
    expect(winner.squadCount).toBe(1);
    expect(winner.purse).toBe(after.room.config.purse - d.lot.currentBid!);
  });

  it("runs a whole auction with one human and three AI owners", { timeout: 120000 }, async () => {
    const { t, room } = await setup(1);
    await t.mutation(api.rooms.start, { token: tokens[0], roomId: room.room._id });
    // The human never bids; bots and timers drive everything to the end.
    for (let i = 0; i < 40000; i++) {
      vi.advanceTimersByTime(500);
      await t.finishInProgressScheduledFunctions();
      if (i % 40 === 0) {
        const r = await t.query(api.rooms.get, { code: room.room.code, token: tokens[0] });
        if (r!.room.status === "done") break;
      }
    }
    const end = (await t.query(api.rooms.get, { code: room.room.code, token: tokens[0] }))!;
    const cfg = end.room.config;
    expect(end.room.status).toBe("done");
    for (const f of end.franchises) {
      expect(f.purse).toBeGreaterThanOrEqual(0);
      expect(f.squadCount).toBeLessThanOrEqual(cfg.squadMax);
      expect(f.overseasCount).toBeLessThanOrEqual(cfg.overseasCap);
      const owned = end.players.filter((p) => p.soldTo === f._id);
      expect(owned.length).toBe(f.squadCount);
      expect(owned.reduce((s, p) => s + (p.soldPrice ?? 0), 0)).toBe(cfg.purse - f.purse);
    }
    const bots = end.franchises.filter((f) => f.isBot);
    expect(bots.reduce((s, f) => s + f.squadCount, 0)).toBeGreaterThan(20);
    console.log(end.franchises.map((f) => `${f.short} ${f.persona ?? "human"}: ${f.squadCount} players, ${f.purse}L left, ${JSON.stringify(f.roleCounts)}`).join("\n"));
    // Every AI squad reaches the minimum and has a keeper.
    for (const f of bots) {
      expect(f.squadCount).toBeGreaterThanOrEqual(cfg.squadMin);
      expect(f.roleCounts.WK).toBeGreaterThanOrEqual(1);
    }
  });
});
