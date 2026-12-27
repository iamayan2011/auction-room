// AI v1: deterministic bot franchises. They run here, on the server, and use the exact
// same bid / pass / drop-out paths as humans, so they obey the same rules and can lose races.

import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { botDecision, dropOutLot, passLot, placeBid } from "./engine";
import * as R from "../shared/rules";

export const consider = internalMutation({
  args: { lotId: v.id("lots"), version: v.number(), franchiseId: v.id("franchises") },
  handler: async (ctx, { lotId, version, franchiseId }) => {
    const lot = await ctx.db.get(lotId);
    if (!lot || lot.version !== version) return; // something changed; a fresh decision was scheduled
    const room = await ctx.db.get(lot.roomId);
    const me = await ctx.db.get(franchiseId);
    if (!room || !me || !me.isBot || !me.botProfile || room.status !== "live") return;
    if (lot.status === "entry" && (lot.leaderId === me._id || lot.passedIds.includes(me._id))) return;
    if (lot.status === "duel" && lot.chaserId !== me._id) return;
    if (lot.status !== "entry" && lot.status !== "duel") return;

    const player = (await ctx.db.get(lot.roomPlayerId))!;
    const amount = R.nextAmount(lot.currentBid, player.base);
    const { limit, reason } = await botDecision(ctx, room, me, player);

    if (amount <= limit) {
      await placeBid(ctx, { lot, room, me, amount, clientBidId: `bot:${me._id}:${lot._id}:${version}` });
      return;
    }

    const wasIn = lot.biddersIds.includes(me._id);
    if (wasIn) {
      await ctx.db.insert("botNotes", {
        roomId: room._id,
        lotId: lot._id,
        franchiseId: me._id,
        text: `Out on ${player.name} at ${R.formatLakhs(lot.currentBid ?? player.base)}: ${reason}, valued at ${R.formatLakhs(Math.max(player.base, limit))}.`,
        at: Date.now(),
      });
    }
    if (lot.status === "duel") await dropOutLot(ctx, lot, room, me);
    else await passLot(ctx, lot, room, me);
  },
});
