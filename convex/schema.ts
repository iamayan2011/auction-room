import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const role = v.union(v.literal("BAT"), v.literal("WK"), v.literal("AR"), v.literal("BOWL"));
export const bowl = v.union(v.literal("pace"), v.literal("spin"), v.literal("none"));
export const roleCounts = v.object({ BAT: v.number(), WK: v.number(), AR: v.number(), BOWL: v.number() });

export const config = v.object({
  purse: v.number(),
  squadMin: v.number(),
  squadMax: v.number(),
  overseasCap: v.number(),
  entrySec: v.number(),
  turnSec: v.number(),
  introSec: v.number(),
  soldSec: v.number(),
  allowReentry: v.boolean(),
  minBase: v.number(),
});

export const botProfile = v.object({
  persona: v.string(),
  tagline: v.string(),
  aggression: v.number(),
  style: v.union(v.literal("front"), v.literal("balanced"), v.literal("saver")),
  roleBias: v.object({
    BAT: v.optional(v.number()),
    WK: v.optional(v.number()),
    AR: v.optional(v.number()),
    BOWL: v.optional(v.number()),
  }),
  spinBias: v.optional(v.number()),
  paceBias: v.optional(v.number()),
  overseasBias: v.optional(v.number()),
  ratingFocus: v.optional(v.number()),
});

export const lotStatus = v.union(
  v.literal("intro"),
  v.literal("entry"),
  v.literal("duel"),
  v.literal("sold"),
  v.literal("unsold"),
);

export default defineSchema({
  guests: defineTable({ token: v.string(), name: v.string() }).index("by_token", ["token"]),

  rooms: defineTable({
    code: v.string(),
    hostGuestId: v.id("guests"),
    status: v.union(v.literal("lobby"), v.literal("live"), v.literal("paused"), v.literal("done")),
    config,
    currentLotId: v.optional(v.id("lots")),
    lotsDone: v.number(),
    totalLots: v.number(),
    createdAt: v.number(),
  }).index("by_code", ["code"]),

  franchises: defineTable({
    roomId: v.id("rooms"),
    seat: v.number(),
    name: v.string(),
    short: v.string(),
    colour: v.string(),
    ownerGuestId: v.optional(v.id("guests")),
    ownerName: v.optional(v.string()),
    isBot: v.boolean(),
    botProfile: v.optional(botProfile),
    purse: v.number(),
    squadCount: v.number(),
    overseasCount: v.number(),
    roleCounts,
  }).index("by_room", ["roomId", "seat"]),

  roomPlayers: defineTable({
    roomId: v.id("rooms"),
    key: v.string(),
    name: v.string(),
    country: v.string(),
    role,
    bowl,
    overseas: v.boolean(),
    base: v.number(),
    rating: v.number(),
    pool: v.string(),
    included: v.boolean(),
    order: v.number(),
    status: v.union(v.literal("queued"), v.literal("sold"), v.literal("unsold")),
    soldTo: v.optional(v.id("franchises")),
    soldPrice: v.optional(v.number()),
  })
    .index("by_room", ["roomId", "order"])
    .index("by_room_status", ["roomId", "status", "order"]),

  lots: defineTable({
    roomId: v.id("rooms"),
    roomPlayerId: v.id("roomPlayers"),
    index: v.number(),
    status: lotStatus,
    currentBid: v.optional(v.number()),
    leaderId: v.optional(v.id("franchises")),
    chaserId: v.optional(v.id("franchises")),
    passedIds: v.array(v.id("franchises")),
    droppedIds: v.array(v.id("franchises")),
    biddersIds: v.array(v.id("franchises")),
    bidCount: v.number(),
    endsAt: v.number(),
    pausedMs: v.optional(v.number()),
    version: v.number(),
  }).index("by_room", ["roomId", "index"]),

  bids: defineTable({
    roomId: v.id("rooms"),
    lotId: v.id("lots"),
    franchiseId: v.id("franchises"),
    amount: v.number(),
    accepted: v.boolean(),
    reason: v.optional(v.string()),
    clientBidId: v.string(),
    at: v.number(),
  })
    .index("by_lot", ["lotId", "at"])
    .index("by_client", ["clientBidId"]),

  botNotes: defineTable({
    roomId: v.id("rooms"),
    lotId: v.id("lots"),
    franchiseId: v.id("franchises"),
    text: v.string(),
    at: v.number(),
  }).index("by_room", ["roomId", "at"]),
});
