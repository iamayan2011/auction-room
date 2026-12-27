import { v } from "convex/values";
import { internalMutation, mutation, query, type MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { dropOutLot, onDeadline, passLot, placeBid, requireGuest, fState, pInfo } from "./engine";
import * as R from "../shared/rules";

export const tick = internalMutation({
  args: { lotId: v.id("lots"), version: v.number() },
  handler: async (ctx, { lotId, version }) => {
    const lot = await ctx.db.get(lotId);
    if (!lot || lot.version !== version) return; // stale deadline
    const room = await ctx.db.get(lot.roomId);
    if (!room || room.status !== "live" || room.currentLotId !== lot._id) return;
    await onDeadline(ctx, lot, room);
  },
});

async function seated(ctx: MutationCtx, token: string, lotId: Id<"lots">) {
  const guest = await requireGuest(ctx, token);
  const lot = await ctx.db.get(lotId);
  if (!lot) throw new Error("No such lot");
  const room = (await ctx.db.get(lot.roomId))!;
  const me = await ctx.db
    .query("franchises")
    .withIndex("by_room", (q) => q.eq("roomId", room._id))
    .filter((q) => q.eq(q.field("ownerGuestId"), guest._id))
    .first();
  return { lot, room, me };
}

export const bid = mutation({
  args: { token: v.string(), lotId: v.id("lots"), amount: v.number(), clientBidId: v.string() },
  handler: async (ctx, a) => {
    const { lot, room, me } = await seated(ctx, a.token, a.lotId);
    if (!me) return { status: "REJECTED" as const, reason: "NOT_SEATED" };
    return placeBid(ctx, { lot, room, me, amount: a.amount, clientBidId: a.clientBidId });
  },
});

export const pass = mutation({
  args: { token: v.string(), lotId: v.id("lots") },
  handler: async (ctx, a) => {
    const { lot, room, me } = await seated(ctx, a.token, a.lotId);
    if (!me) return { status: "REJECTED" as const };
    return passLot(ctx, lot, room, me);
  },
});

export const dropOut = mutation({
  args: { token: v.string(), lotId: v.id("lots") },
  handler: async (ctx, a) => {
    const { lot, room, me } = await seated(ctx, a.token, a.lotId);
    if (!me) return { status: "REJECTED" as const };
    return dropOutLot(ctx, lot, room, me);
  },
});

/** Everything the podium needs, in one subscription. */
export const current = query({
  args: { roomId: v.id("rooms") },
  handler: async (ctx, { roomId }) => {
    const room = await ctx.db.get(roomId);
    if (!room?.currentLotId) return null;
    const lot = await ctx.db.get(room.currentLotId);
    if (!lot) return null;
    const player = (await ctx.db.get(lot.roomPlayerId))!;
    const teams = await ctx.db
      .query("franchises")
      .withIndex("by_room", (q) => q.eq("roomId", roomId))
      .collect();
    const queued = await ctx.db
      .query("roomPlayers")
      .withIndex("by_room_status", (q) => q.eq("roomId", roomId).eq("status", "queued"))
      .collect();
    const remaining = queued.map(pInfo);
    if (!remaining.some((p) => p.key === player.key)) remaining.push(pInfo(player));
    const market = R.roomMarket(teams.map(fState), remaining, room.config);
    const valuation = R.fairPrice(player, market, room.config);

    const feed = await ctx.db
      .query("bids")
      .withIndex("by_lot", (q) => q.eq("lotId", lot._id))
      .order("desc")
      .take(14);
    return {
      lot,
      player,
      valuation,
      nextAmount: R.nextAmount(lot.currentBid, player.base),
      feed: feed.map((b) => ({ id: b._id, franchiseId: b.franchiseId, amount: b.amount, accepted: b.accepted, reason: b.reason, at: b.at })),
      upcoming: queued.filter((p) => p._id !== player._id).slice(0, 8),
    };
  },
});
