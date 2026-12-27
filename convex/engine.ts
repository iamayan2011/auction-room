// The lot state machine. Plain async helpers called from mutations; not functions themselves.
//
//   intro → entry ⇄ duel → sold | unsold → (next lot) intro …
//
// The server stores one deadline per lot (endsAt) plus a version. Every deadline schedules
// `lots.tick` with the version it belongs to; any state change bumps the version, so stale
// ticks (and stale bot decisions) do nothing.

import type { MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import * as R from "../shared/rules";

type Lot = Doc<"lots">;
type Room = Doc<"rooms">;
type Franchise = Doc<"franchises">;
type RoomPlayer = Doc<"roomPlayers">;

export const fState = (f: Franchise): R.FranchiseState => ({
  purse: f.purse,
  squadCount: f.squadCount,
  overseasCount: f.overseasCount,
  roleCounts: f.roleCounts,
});

export const pInfo = (p: RoomPlayer): R.PlayerInfo => ({
  key: p.key,
  name: p.name,
  country: p.country,
  role: p.role,
  bowl: p.bowl,
  overseas: p.overseas,
  base: p.base,
  rating: p.rating,
});

export async function requireGuest(ctx: MutationCtx, token: string) {
  const g = await ctx.db
    .query("guests")
    .withIndex("by_token", (q) => q.eq("token", token))
    .unique();
  if (!g) throw new Error("Unknown guest. Refresh the page.");
  return g;
}

export async function roomFranchises(ctx: MutationCtx, roomId: Id<"rooms">) {
  return ctx.db
    .query("franchises")
    .withIndex("by_room", (q) => q.eq("roomId", roomId))
    .collect();
}

async function queuedPlayers(ctx: MutationCtx, roomId: Id<"rooms">) {
  return ctx.db
    .query("roomPlayers")
    .withIndex("by_room_status", (q) => q.eq("roomId", roomId).eq("status", "queued"))
    .collect();
}

/** Teams other than the leader that may name `amount` on this player right now. */
function eligibleOf(
  all: Franchise[],
  lot: Pick<Lot, "leaderId" | "droppedIds">,
  player: RoomPlayer,
  amount: number,
  cfg: R.AuctionConfig,
) {
  return all.filter(
    (f) =>
      f._id !== lot.leaderId &&
      (cfg.allowReentry || !lot.droppedIds.includes(f._id)) &&
      R.canBid(fState(f), player, amount, cfg) === null,
  );
}

async function scheduleTick(ctx: MutationCtx, lotId: Id<"lots">, endsAt: number, version: number) {
  await ctx.scheduler.runAt(endsAt, internal.lots.tick, { lotId, version });
}

// ---------- lot lifecycle ----------

export async function startNextLot(ctx: MutationCtx, room: Room) {
  const [queued, teams] = await Promise.all([queuedPlayers(ctx, room._id), roomFranchises(ctx, room._id)]);
  const anyoneCanBuy = teams.some((f) => f.squadCount < room.config.squadMax);
  if (queued.length === 0 || !anyoneCanBuy) {
    await ctx.db.patch(room._id, { status: "done" });
    return;
  }
  const next = queued[0];
  const now = Date.now();
  const endsAt = now + room.config.introSec * 1000;
  const lotId = await ctx.db.insert("lots", {
    roomId: room._id,
    roomPlayerId: next._id,
    index: room.lotsDone,
    status: "intro",
    passedIds: [],
    droppedIds: [],
    biddersIds: [],
    bidCount: 0,
    endsAt,
    version: 0,
  });
  await ctx.db.patch(room._id, { currentLotId: lotId });
  await scheduleTick(ctx, lotId, endsAt, 0);
}

async function openFirstWindow(ctx: MutationCtx, lot: Lot, room: Room) {
  const player = (await ctx.db.get(lot.roomPlayerId))!;
  const teams = await roomFranchises(ctx, room._id);
  if (eligibleOf(teams, lot, player, player.base, room.config).length === 0) {
    return markUnsold(ctx, lot, room);
  }
  const endsAt = Date.now() + room.config.entrySec * 1000;
  const version = lot.version + 1;
  await ctx.db.patch(lot._id, { status: "entry", endsAt, version, passedIds: [] });
  await scheduleTick(ctx, lot._id, endsAt, version);
  await scheduleBots(ctx, { ...lot, status: "entry", endsAt, version, passedIds: [] }, room, teams, player);
}

/** Chaser dropped or timed out: the leader keeps the bid and every other team may enter. */
export async function openEntry(ctx: MutationCtx, lot: Lot, room: Room, droppedId: Id<"franchises"> | undefined) {
  const player = (await ctx.db.get(lot.roomPlayerId))!;
  const teams = await roomFranchises(ctx, room._id);
  const droppedIds = droppedId && !lot.droppedIds.includes(droppedId) ? [...lot.droppedIds, droppedId] : lot.droppedIds;
  const amount = R.nextAmount(lot.currentBid, player.base);
  if (eligibleOf(teams, { ...lot, droppedIds }, player, amount, room.config).length === 0) {
    return sell(ctx, { ...lot, droppedIds }, room);
  }
  const endsAt = Date.now() + room.config.entrySec * 1000;
  const version = lot.version + 1;
  const patch = { status: "entry" as const, chaserId: undefined, droppedIds, passedIds: [], endsAt, version };
  await ctx.db.patch(lot._id, patch);
  await scheduleTick(ctx, lot._id, endsAt, version);
  await scheduleBots(ctx, { ...lot, ...patch }, room, teams, player);
}

export async function sell(ctx: MutationCtx, lot: Lot, room: Room) {
  if (!lot.leaderId || lot.currentBid === undefined) return markUnsold(ctx, lot, room);
  const [winner, player] = await Promise.all([ctx.db.get(lot.leaderId), ctx.db.get(lot.roomPlayerId)]);
  if (!winner || !player) return;
  const price = lot.currentBid;
  await ctx.db.patch(winner._id, {
    purse: winner.purse - price,
    squadCount: winner.squadCount + 1,
    overseasCount: winner.overseasCount + (player.overseas ? 1 : 0),
    roleCounts: { ...winner.roleCounts, [player.role]: winner.roleCounts[player.role] + 1 },
  });
  await ctx.db.patch(player._id, { status: "sold", soldTo: winner._id, soldPrice: price });
  if (winner.isBot && winner.botProfile) {
    await ctx.db.insert("botNotes", {
      roomId: room._id,
      lotId: lot._id,
      franchiseId: winner._id,
      text: `Got ${player.name} for ${R.formatLakhs(price)}.`,
      at: Date.now(),
    });
  }
  await finishLot(ctx, lot, room, "sold");
}

export async function markUnsold(ctx: MutationCtx, lot: Lot, room: Room) {
  await ctx.db.patch(lot.roomPlayerId, { status: "unsold" });
  await finishLot(ctx, lot, room, "unsold");
}

async function finishLot(ctx: MutationCtx, lot: Lot, room: Room, status: "sold" | "unsold") {
  const endsAt = Date.now() + room.config.soldSec * 1000;
  const version = lot.version + 1;
  await ctx.db.patch(lot._id, { status, endsAt, version, chaserId: undefined });
  await ctx.db.patch(room._id, { lotsDone: room.lotsDone + 1 });
  await scheduleTick(ctx, lot._id, endsAt, version);
}

/** The single deadline handler. */
export async function onDeadline(ctx: MutationCtx, lot: Lot, room: Room) {
  switch (lot.status) {
    case "intro":
      return openFirstWindow(ctx, lot, room);
    case "duel":
      return openEntry(ctx, lot, room, lot.chaserId); // chaser ran out of time
    case "entry":
      return lot.leaderId ? sell(ctx, lot, room) : markUnsold(ctx, lot, room);
    case "sold":
    case "unsold":
      return startNextLot(ctx, (await ctx.db.get(room._id))!);
  }
}

// ---------- actions shared by humans and bots ----------

export type BidResult =
  | { status: "ACCEPTED"; endsAt: number; idempotent?: boolean }
  | { status: "REJECTED"; reason: string; idempotent?: boolean };

export async function placeBid(
  ctx: MutationCtx,
  args: { lot: Lot; room: Room; me: Franchise; amount: number; clientBidId: string },
): Promise<BidResult> {
  const { lot, room, me, amount, clientBidId } = args;
  const dup = await ctx.db
    .query("bids")
    .withIndex("by_client", (q) => q.eq("clientBidId", clientBidId))
    .first();
  if (dup) {
    return dup.accepted
      ? { status: "ACCEPTED", endsAt: lot.endsAt, idempotent: true }
      : { status: "REJECTED", reason: dup.reason ?? "STALE", idempotent: true };
  }
  const player = (await ctx.db.get(lot.roomPlayerId))!;
  const cfg = room.config;
  const now = Date.now();

  let reason: string | null = null;
  if (room.status !== "live") reason = "PAUSED";
  else if ((lot.status !== "entry" && lot.status !== "duel") || now >= lot.endsAt || room.currentLotId !== lot._id)
    reason = "CLOSED";
  else if (lot.leaderId === me._id) reason = "LEADING";
  else if (lot.status === "duel" && lot.chaserId !== me._id) reason = "DUEL_FULL";
  else if (!cfg.allowReentry && lot.droppedIds.includes(me._id)) reason = "REENTRY_OFF";
  else if (amount !== R.nextAmount(lot.currentBid, player.base)) reason = "STALE";
  else reason = R.canBid(fState(me), player, amount, cfg);

  await ctx.db.insert("bids", {
    roomId: room._id,
    lotId: lot._id,
    franchiseId: me._id,
    amount,
    accepted: reason === null,
    reason: reason ?? undefined,
    clientBidId,
    at: now,
  });
  if (reason) return { status: "REJECTED", reason };

  const firstBid = !lot.leaderId;
  const endsAt = now + (firstBid ? cfg.entrySec : cfg.turnSec) * 1000;
  const version = lot.version + 1;
  const patch = {
    currentBid: amount,
    leaderId: me._id,
    chaserId: firstBid ? undefined : lot.leaderId, // the old leader must answer
    status: (firstBid ? "entry" : "duel") as Lot["status"], // first bid keeps the window open
    passedIds: [],
    biddersIds: lot.biddersIds.includes(me._id) ? lot.biddersIds : [...lot.biddersIds, me._id],
    bidCount: lot.bidCount + 1,
    endsAt,
    version,
  };
  await ctx.db.patch(lot._id, patch);
  await scheduleTick(ctx, lot._id, endsAt, version);
  const teams = await roomFranchises(ctx, room._id);
  await scheduleBots(ctx, { ...lot, ...patch }, room, teams, player);
  return { status: "ACCEPTED", endsAt };
}

export async function passLot(ctx: MutationCtx, lot: Lot, room: Room, me: Franchise) {
  if (room.status !== "live" || lot.status !== "entry" || lot.leaderId === me._id) return { status: "REJECTED" as const };
  if (lot.passedIds.includes(me._id)) return { status: "ACCEPTED" as const };
  const passedIds = [...lot.passedIds, me._id];
  await ctx.db.patch(lot._id, { passedIds }); // no version bump: the window's tick stays valid
  const player = (await ctx.db.get(lot.roomPlayerId))!;
  const teams = await roomFranchises(ctx, room._id);
  const amount = R.nextAmount(lot.currentBid, player.base);
  const stillIn = eligibleOf(teams, lot, player, amount, room.config).filter((f) => !passedIds.includes(f._id));
  if (stillIn.length === 0) {
    // Early hammer: nobody else wants it.
    const fresh = (await ctx.db.get(lot._id))!;
    if (fresh.leaderId) await sell(ctx, fresh, room);
    else await markUnsold(ctx, fresh, room);
  }
  return { status: "ACCEPTED" as const };
}

export async function dropOutLot(ctx: MutationCtx, lot: Lot, room: Room, me: Franchise) {
  if (room.status !== "live" || lot.status !== "duel" || lot.chaserId !== me._id) return { status: "REJECTED" as const };
  await openEntry(ctx, lot, room, me._id);
  return { status: "ACCEPTED" as const };
}

// ---------- bots ----------

/** Ask each bot that may act to consider the lot after a human-like delay. */
export async function scheduleBots(ctx: MutationCtx, lot: Lot, room: Room, teams: Franchise[], player: RoomPlayer) {
  const now = Date.now();
  const left = lot.endsAt - now;
  let actors: Franchise[] = [];
  if (lot.status === "entry") {
    const amount = R.nextAmount(lot.currentBid, player.base);
    actors = eligibleOf(teams, lot, player, amount, room.config).filter((f) => f.isBot && !lot.passedIds.includes(f._id));
  } else if (lot.status === "duel" && lot.chaserId) {
    const chaser = teams.find((f) => f._id === lot.chaserId);
    if (chaser?.isBot) actors = [chaser];
  }
  for (const f of actors) {
    // Mostly quick reactions; sometimes a bot waits until "going once" for drama.
    const late = Math.random() < 0.2 && left > 6000;
    let delay = late ? left * (0.55 + Math.random() * 0.25) : 700 + Math.random() * 2200;
    delay = Math.max(250, Math.min(delay, left - 400));
    await ctx.scheduler.runAfter(delay, internal.bots.consider, {
      lotId: lot._id,
      version: lot.version,
      franchiseId: f._id,
    });
  }
}

export async function botDecision(ctx: MutationCtx, room: Room, me: Franchise, player: RoomPlayer) {
  const [teams, queued] = await Promise.all([roomFranchises(ctx, room._id), queuedPlayers(ctx, room._id)]);
  const remaining = queued.map(pInfo);
  if (!remaining.some((p) => p.key === player.key)) remaining.push(pInfo(player));
  const market = R.roomMarket(teams.map(fState), remaining, room.config);
  return R.botLimit({
    franchise: fState(me),
    profile: me.botProfile!,
    player: pInfo(player),
    market,
    cfg: room.config,
    progress: room.totalLots ? room.lotsDone / room.totalLots : 0,
    playersLeft: remaining.length,
    seed: `${me._id}:${player.key}`,
  });
}
