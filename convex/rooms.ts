import { v } from "convex/values";
import { mutation, query, type MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { config as configValidator } from "./schema";
import { requireGuest, roomFranchises, startNextLot, markUnsold, scheduleBots } from "./engine";
import * as R from "../shared/rules";
import { CATALOG, POOL_ORDER, poolOf } from "../shared/players";

const PRESETS = [
  { name: "Mumbai Mavericks", short: "MMV", colour: "#2563eb" },
  { name: "Chennai Cyclones", short: "CCY", colour: "#eab308" },
  { name: "Bengaluru Blazers", short: "BBZ", colour: "#dc2626" },
  { name: "Kolkata Comets", short: "KCM", colour: "#7c3aed" },
  { name: "Delhi Thunder", short: "DTH", colour: "#0ea5e9" },
  { name: "Hyderabad Hawks", short: "HHK", colour: "#f97316" },
  { name: "Jaipur Jaguars", short: "JJG", colour: "#ec4899" },
  { name: "Punjab Panthers", short: "PPN", colour: "#94a3b8" },
  { name: "Lucknow Lancers", short: "LLN", colour: "#14b8a6" },
  { name: "Ahmedabad Aces", short: "AAC", colour: "#65a30d" },
];

const CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

async function newCode(ctx: MutationCtx) {
  for (let i = 0; i < 20; i++) {
    const code = Array.from({ length: 6 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join("");
    const clash = await ctx.db
      .query("rooms")
      .withIndex("by_code", (q) => q.eq("code", code))
      .first();
    if (!clash) return code;
  }
  throw new Error("Could not allocate a room code");
}

const shortOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join("")
    .slice(0, 3)
    .toUpperCase()
    .padEnd(3, name.replace(/\s/g, "").toUpperCase().slice(1, 3) || "X");

function seatDoc(roomId: Id<"rooms">, seat: number, purse: number) {
  const p = PRESETS[seat % PRESETS.length];
  return {
    roomId,
    seat,
    name: p.name,
    short: p.short,
    colour: p.colour,
    isBot: false,
    purse,
    squadCount: 0,
    overseasCount: 0,
    roleCounts: R.emptyRoleCounts(),
  };
}

async function hostRoom(ctx: MutationCtx, token: string, roomId: Id<"rooms">) {
  const guest = await requireGuest(ctx, token);
  const room = await ctx.db.get(roomId);
  if (!room) throw new Error("No such room");
  if (room.hostGuestId !== guest._id) throw new Error("Only the host can do that");
  return { guest, room };
}

function profileFor(seat: number) {
  return R.BOT_PROFILES[seat % R.BOT_PROFILES.length];
}

// ---------- lobby ----------

export const create = mutation({
  args: { token: v.string(), seats: v.number() },
  handler: async (ctx, { token, seats }) => {
    const guest = await requireGuest(ctx, token);
    const n = Math.max(2, Math.min(10, Math.round(seats)));
    const code = await newCode(ctx);
    const roomId = await ctx.db.insert("rooms", {
      code,
      hostGuestId: guest._id,
      status: "lobby",
      config: R.DEFAULT_CONFIG,
      lotsDone: 0,
      totalLots: 0,
      createdAt: Date.now(),
    });
    for (let s = 0; s < n; s++) {
      const doc = seatDoc(roomId, s, R.DEFAULT_CONFIG.purse);
      if (s === 0) await ctx.db.insert("franchises", { ...doc, ownerGuestId: guest._id, ownerName: guest.name });
      else await ctx.db.insert("franchises", { ...doc, isBot: true, botProfile: profileFor(s) });
    }
    for (const p of CATALOG) {
      await ctx.db.insert("roomPlayers", { roomId, ...p, pool: poolOf(p), included: true, order: 0, status: "queued" });
    }
    return code;
  },
});

export const get = query({
  args: { code: v.string(), token: v.string() },
  handler: async (ctx, { code, token }) => {
    const room = await ctx.db
      .query("rooms")
      .withIndex("by_code", (q) => q.eq("code", code.toUpperCase()))
      .first();
    if (!room) return null;
    const guest = await ctx.db
      .query("guests")
      .withIndex("by_token", (q) => q.eq("token", token))
      .unique();
    const franchises = await ctx.db
      .query("franchises")
      .withIndex("by_room", (q) => q.eq("roomId", room._id))
      .collect();
    const players = await ctx.db
      .query("roomPlayers")
      .withIndex("by_room", (q) => q.eq("roomId", room._id))
      .collect();
    const notes = await ctx.db
      .query("botNotes")
      .withIndex("by_room", (q) => q.eq("roomId", room._id))
      .order("desc")
      .take(12);
    const mine = guest ? franchises.find((f) => f.ownerGuestId === guest._id) : undefined;
    return {
      room,
      franchises: franchises.map(({ botProfile, ...f }) => ({
        ...f,
        persona: botProfile?.persona,
        tagline: botProfile?.tagline,
      })),
      players,
      notes,
      meId: guest?._id ?? null,
      myFranchiseId: mine?._id ?? null,
      isHost: !!guest && guest._id === room.hostGuestId,
    };
  },
});

export const claimSeat = mutation({
  args: { token: v.string(), franchiseId: v.id("franchises") },
  handler: async (ctx, { token, franchiseId }) => {
    const guest = await requireGuest(ctx, token);
    const seat = await ctx.db.get(franchiseId);
    if (!seat) throw new Error("No such seat");
    const room = (await ctx.db.get(seat.roomId))!;
    if (room.status === "done") throw new Error("The auction is over");
    if (seat.ownerGuestId && seat.ownerGuestId !== guest._id) throw new Error("Seat taken");
    if (room.status !== "lobby" && !seat.isBot) throw new Error("Seat not available");
    for (const f of await roomFranchises(ctx, room._id)) {
      if (f.ownerGuestId === guest._id && f._id !== seat._id) {
        if (room.status !== "lobby") throw new Error("You already have a seat");
        await ctx.db.patch(f._id, { ownerGuestId: undefined, ownerName: undefined });
      }
    }
    // Taking over a bot mid-auction is allowed: a late friend replaces the AI.
    await ctx.db.patch(seat._id, { ownerGuestId: guest._id, ownerName: guest.name, isBot: false, botProfile: undefined });
  },
});

export const leaveSeat = mutation({
  args: { token: v.string(), franchiseId: v.id("franchises") },
  handler: async (ctx, { token, franchiseId }) => {
    const guest = await requireGuest(ctx, token);
    const seat = await ctx.db.get(franchiseId);
    if (!seat || seat.ownerGuestId !== guest._id) throw new Error("Not your seat");
    const room = (await ctx.db.get(seat.roomId))!;
    // Leaving during the auction hands the seat to a bot so the room keeps going.
    const toBot = room.status !== "lobby";
    await ctx.db.patch(seat._id, {
      ownerGuestId: undefined,
      ownerName: undefined,
      isBot: toBot,
      botProfile: toBot ? profileFor(seat.seat) : undefined,
    });
  },
});

export const updateSeat = mutation({
  args: { token: v.string(), franchiseId: v.id("franchises"), name: v.string(), colour: v.string() },
  handler: async (ctx, { token, franchiseId, name, colour }) => {
    const guest = await requireGuest(ctx, token);
    const seat = await ctx.db.get(franchiseId);
    if (!seat) throw new Error("No such seat");
    const room = (await ctx.db.get(seat.roomId))!;
    if (seat.ownerGuestId !== guest._id && room.hostGuestId !== guest._id) throw new Error("Not your seat");
    const clean = name.trim().slice(0, 28) || seat.name;
    if (!/^#[0-9a-fA-F]{6}$/.test(colour)) throw new Error("Bad colour");
    await ctx.db.patch(seat._id, { name: clean, short: shortOf(clean), colour });
  },
});

export const setBot = mutation({
  args: { token: v.string(), franchiseId: v.id("franchises"), isBot: v.boolean() },
  handler: async (ctx, { token, franchiseId, isBot }) => {
    const seat = await ctx.db.get(franchiseId);
    if (!seat) throw new Error("No such seat");
    const { room } = await hostRoom(ctx, token, seat.roomId);
    if (room.status === "lobby" && seat.ownerGuestId) throw new Error("A person holds that seat");
    if (room.status !== "lobby" && !isBot) throw new Error("Seats can only be handed to bots once live");
    await ctx.db.patch(seat._id, {
      isBot,
      botProfile: isBot ? profileFor(seat.seat) : undefined,
      ownerGuestId: isBot ? undefined : seat.ownerGuestId,
      ownerName: isBot ? undefined : seat.ownerName,
    });
    if (isBot && room.status === "live" && room.currentLotId) {
      const lot = (await ctx.db.get(room.currentLotId))!;
      if (lot.status === "entry" || lot.status === "duel") {
        const player = (await ctx.db.get(lot.roomPlayerId))!;
        await scheduleBots(ctx, lot, room, await roomFranchises(ctx, room._id), player);
      }
    }
  },
});

export const addSeat = mutation({
  args: { token: v.string(), roomId: v.id("rooms") },
  handler: async (ctx, { token, roomId }) => {
    const { room } = await hostRoom(ctx, token, roomId);
    if (room.status !== "lobby") throw new Error("Auction already started");
    const seats = await roomFranchises(ctx, roomId);
    if (seats.length >= 10) throw new Error("Max 10 franchises");
    const s = Math.max(...seats.map((f) => f.seat)) + 1;
    await ctx.db.insert("franchises", { ...seatDoc(roomId, s, room.config.purse), isBot: true, botProfile: profileFor(s) });
  },
});

export const removeSeat = mutation({
  args: { token: v.string(), franchiseId: v.id("franchises") },
  handler: async (ctx, { token, franchiseId }) => {
    const seat = await ctx.db.get(franchiseId);
    if (!seat) return;
    const { room } = await hostRoom(ctx, token, seat.roomId);
    if (room.status !== "lobby") throw new Error("Auction already started");
    if (seat.ownerGuestId) throw new Error("A person holds that seat");
    if ((await roomFranchises(ctx, room._id)).length <= 2) throw new Error("Need at least 2 franchises");
    await ctx.db.delete(seat._id);
  },
});

export const updateConfig = mutation({
  args: { token: v.string(), roomId: v.id("rooms"), config: configValidator },
  handler: async (ctx, { token, roomId, config }) => {
    const { room } = await hostRoom(ctx, token, roomId);
    if (room.status !== "lobby") throw new Error("Auction already started");
    const c = {
      ...config,
      purse: R.clamp(Math.round(config.purse), 500, 50000),
      squadMax: R.clamp(Math.round(config.squadMax), 1, 25),
      overseasCap: R.clamp(Math.round(config.overseasCap), 0, 25),
      entrySec: R.clamp(Math.round(config.entrySec), 8, 30),
      turnSec: R.clamp(Math.round(config.turnSec), 5, 20),
      introSec: R.clamp(Math.round(config.introSec), 2, 8),
      soldSec: R.clamp(Math.round(config.soldSec), 2, 6),
      minBase: R.DEFAULT_CONFIG.minBase,
    };
    c.squadMin = R.clamp(Math.round(config.squadMin), 0, c.squadMax);
    await ctx.db.patch(room._id, { config: c });
  },
});

export const setIncluded = mutation({
  args: {
    token: v.string(),
    roomId: v.id("rooms"),
    playerIds: v.array(v.id("roomPlayers")),
    included: v.boolean(),
  },
  handler: async (ctx, { token, roomId, playerIds, included }) => {
    const { room } = await hostRoom(ctx, token, roomId);
    if (room.status !== "lobby") throw new Error("Auction already started");
    for (const id of playerIds) {
      const p = await ctx.db.get(id);
      if (p && p.roomId === roomId) await ctx.db.patch(id, { included });
    }
  },
});

// ---------- run the auction ----------

function shuffle<T>(xs: T[]) {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const start = mutation({
  args: { token: v.string(), roomId: v.id("rooms") },
  handler: async (ctx, { token, roomId }) => {
    const { room } = await hostRoom(ctx, token, roomId);
    if (room.status !== "lobby") throw new Error("Already started");
    const seats = await roomFranchises(ctx, roomId);
    if (seats.length < 2) throw new Error("Need at least 2 franchises");

    const all = await ctx.db
      .query("roomPlayers")
      .withIndex("by_room", (q) => q.eq("roomId", roomId))
      .collect();
    const pool = all.filter((p) => p.included);
    if (pool.length < seats.length) throw new Error(`Add at least ${seats.length} players`);
    for (const p of all) if (!p.included) await ctx.db.delete(p._id);

    // Keep the minimum squad achievable for the pool size.
    const perTeam = Math.floor(pool.length / seats.length);
    const cfg = { ...room.config, squadMin: Math.min(room.config.squadMin, perTeam) };

    // Pools in a fixed order, shuffled inside, like a real draw.
    let order = 0;
    for (const name of POOL_ORDER) {
      for (const p of shuffle(pool.filter((x) => x.pool === name))) await ctx.db.patch(p._id, { order: order++ });
    }

    for (const f of seats) {
      const human = !!f.ownerGuestId;
      await ctx.db.patch(f._id, {
        purse: cfg.purse,
        squadCount: 0,
        overseasCount: 0,
        roleCounts: R.emptyRoleCounts(),
        isBot: !human,
        botProfile: human ? undefined : (f.botProfile ?? profileFor(f.seat)),
      });
    }
    await ctx.db.patch(roomId, { status: "live", config: cfg, totalLots: pool.length, lotsDone: 0 });
    await startNextLot(ctx, (await ctx.db.get(roomId))!);
  },
});

async function currentLot(ctx: MutationCtx, room: Doc<"rooms">) {
  return room.currentLotId ? await ctx.db.get(room.currentLotId) : null;
}

export const pause = mutation({
  args: { token: v.string(), roomId: v.id("rooms") },
  handler: async (ctx, { token, roomId }) => {
    const { room } = await hostRoom(ctx, token, roomId);
    if (room.status !== "live") return;
    const lot = await currentLot(ctx, room);
    if (lot) {
      // Bumping the version cancels the pending tick and any bot decisions.
      await ctx.db.patch(lot._id, { pausedMs: Math.max(1500, lot.endsAt - Date.now()), version: lot.version + 1 });
    }
    await ctx.db.patch(roomId, { status: "paused" });
  },
});

export const resume = mutation({
  args: { token: v.string(), roomId: v.id("rooms") },
  handler: async (ctx, { token, roomId }) => {
    const { room } = await hostRoom(ctx, token, roomId);
    if (room.status !== "paused") return;
    await ctx.db.patch(roomId, { status: "live" });
    const lot = await currentLot(ctx, room);
    if (!lot) return;
    // Give people a moment back: at least 5 s on an open lot.
    const open = lot.status === "entry" || lot.status === "duel";
    const ms = Math.max(open ? 5000 : 1500, lot.pausedMs ?? 3000);
    const endsAt = Date.now() + ms;
    const version = lot.version + 1;
    await ctx.db.patch(lot._id, { endsAt, version, pausedMs: undefined });
    await ctx.scheduler.runAt(endsAt, internal.lots.tick, { lotId: lot._id, version });
    if (open) {
      const fresh = (await ctx.db.get(lot._id))!;
      const player = (await ctx.db.get(lot.roomPlayerId))!;
      await scheduleBots(ctx, fresh, { ...room, status: "live" }, await roomFranchises(ctx, roomId), player);
    }
  },
});

export const skip = mutation({
  args: { token: v.string(), roomId: v.id("rooms") },
  handler: async (ctx, { token, roomId }) => {
    const { room } = await hostRoom(ctx, token, roomId);
    if (room.status !== "live") throw new Error("Resume first");
    const lot = await currentLot(ctx, room);
    if (!lot || lot.status === "sold" || lot.status === "unsold") return;
    await markUnsold(ctx, lot, room);
  },
});
