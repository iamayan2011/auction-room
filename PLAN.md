# Auction Room — First Cut Plan (v0.1)

Source: "Auction Room: Engineering Spike" doc (2026-12-06). This plan narrows it to a
first playable version: a fully working free auction room, a first version of AI
bot franchises, and a small hand-curated player set we can enrich later.

## 1. Scope of v0.1

**In**

| Area | What ships |
|---|---|
| Rooms & lobby (Spike 2) | Guest identity (no sign-up), create room with 6-char code, invite link `/r/ABC123`, claim a franchise seat (custom name + colour), mark empty seats as Bot, host config (purse, squad min/max, overseas cap, timers), player list from the bundled catalog (pick all / by pool) |
| Bidding core (Spike 3) | Full duel state machine: `intro → entry ⇄ duel → sold / unsold`, compare-and-set bids, entry window + duel turn timers via `ctx.scheduler.runAt`, versioned ticks, Pass + early hammer, re-entry, idempotent `clientBidId`, purse reserve / squad / overseas rules as pure functions |
| Live feel (Spike 4, lite) | Podium with player card, big current bid, duel lane, countdown ring derived from `endsAt`, auctioneer lines ("going once / twice / sold") via browser Web Speech API, SOLD stamp, "bot thinking" lines, bid feed, haptic buzz on mobile |
| Resilience (Spike 5, lite) | Convex auto-reconnect, "Reconnecting…" banner, host controls: pause / resume / skip |
| Players (Spike 6, lite) | ~60 hand-curated T20 players in `data/players.json` (name, country, role, overseas, bowling type, base price, rating). No ingestion pipeline yet |
| Valuation (Spike 7, lite) | Rating → fair price curve, room inflation (purse left ÷ value left), role scarcity, franchise need; shown on the podium as a range |
| AI v1 (Spike 8, deterministic) | Server-side bot bidders with personalities (aggression, role biases, spending style), squad-need awareness, human-like delays, same `bid` mutation as humans |
| Mobile | Mobile-first layout: seat strip scrolls horizontally, podium + paddle fit one screen, big thumb-zone paddle, safe-area insets |
| Results | Final squads per franchise with spend summary |

**Out (v0.2+)**: LLM strategist (Mastra), Cricsheet/Wikidata pipeline, proxy bids,
presence dots, host handover, pre-generated TTS clips, crowd audio, replay, spectator
reactions, accelerated unsold round, RTM, Google sign-in.

## 2. Stack

- **Frontend**: Vite + React 18 + TypeScript + Tailwind CSS, React Router.
- **Backend**: Convex (queries, mutations, scheduler). No Redis.
- **Shared rules**: `shared/rules.ts` — pure functions imported by Convex functions, the UI and the bots.
- **Tests**: Vitest for rules; `convex-test` for bid mutation races.
- **Package manager**: pnpm. Single package (monorepo split later if needed).

Dev runs against a local Convex backend (`npx convex dev`), so no cloud project is
needed to try it. Deploy later = Convex cloud project + Vercel/Netlify static host.

## 3. Data model (Spike 1, as built)

All money is integer **lakhs** (₹1cr = 100).

- `guests` — token (secret), name
- `rooms` — code, hostGuestId, status (`lobby|live|paused|done`), config, currentLotId, lotOrder
- `franchises` — roomId, name, colour, ownerGuestId | null, isBot, botProfile, purse, squadCount, overseasCount, roleCounts
- `roomPlayers` — roomId, playerKey, snapshot of player fields, pool, status (`queued|sold|unsold`), soldTo, soldPrice
- `lots` — roomId, roomPlayerId, status, currentBid, leaderId, chaserId, passedIds, droppedIds, endsAt, version
- `bids` — append-only log (lotId, franchiseId, amount, accepted, reason, clientBidId, at)
- `botNotes` — "bot thinking" lines per lot

The bid mutation reads 2 docs and writes 2 (lot + bid log), matching the spike.

## 4. AI v1 — how bots decide

Deterministic, free, runs inside Convex (no browser involvement):

1. **Fair price** = curve(rating) × room inflation × role scarcity.
2. **Personal limit** = fair × (0.75 + aggression × 0.5) × need multiplier (missing roles ×1.3, full roles ×0.4) × bias (e.g. "loves spinners" ×1.25) × spending-style factor for early vs late lots, capped by `maxBid` (purse minus reserve for remaining mandatory slots).
3. On every lot change (entry window opens, or bot becomes chaser), schedule `bots.consider` after a 0.6–2.5 s human-like delay; if `nextAmount ≤ limit` it calls the same internal bid path as humans, else it passes / drops.
4. After each sold lot, the bot writes a one-line reason ("Needed a death bowler, stopped at ₹8cr").

v0.2: a Mastra (or plain LLM) strategist writes per-pool targets & maxPrice between pools, under a daily budget, with deterministic fallback.

## 5. Is it safe to run AI teams over WebRTC?

We don't use WebRTC, and AI teams should **not** run in a player's browser:

- **Cheating**: if a peer's browser ran the bots, that player could read every bot's price limit from devtools, or tamper with the bot code to make bots overpay rivals' targets.
- **Authority**: in peer-to-peer, someone's browser must be the source of truth for bids and timers. That browser can be modified; Convex mutations cannot.
- **Fragility**: if that peer's phone sleeps or drops, the bots and the timer go with it.
- **Privacy**: WebRTC exposes players' IP addresses to each other unless relayed through TURN.

So bots run **server-side as Convex scheduled mutations** and go through the same `bid` mutation and rule checks as humans. Browsers only send "raise to ₹X" and render state. WebRTC would only make sense later for voice chat between friends, which is unrelated to bid authority.

## 6. Unknowns / open questions

| # | Question | v0.1 decision (change any time) |
|---|---|---|
| 1 | Product name & domain (no "IPL") | Working name **"Paddle Up"**; repo `auction-room` |
| 2 | RTM (right to match) | Not in v0.1 |
| 3 | Max room size | 2–10 franchises |
| 4 | Where the LLM strategist runs & which model/key | Deferred to v0.2; needs an API key decision |
| 5 | Guest identity | Random secret token in localStorage, sent with each call. Fine for friends; Convex Auth (anonymous + Google) in v0.2 |
| 6 | Hosting | Local dev first; Convex cloud + Vercel when you want a shareable URL (needs your go-ahead) |
| 7 | Player ratings accuracy | Hand-estimated for ~60 players, labelled as approximate; replaced by Spike 6/7 pipeline |
| 8 | Convex free-plan limits under many rooms | Check before public launch |

## 7. Build steps

1. Scaffold Vite + React + Tailwind + Convex; repo on GitHub (`iamayan2011/auction-room`, private).
2. `shared/rules.ts` (ladder, reserve, canBid, eligibility, valuation) + unit tests.
3. Convex schema + guests/rooms/franchises/lobby mutations.
4. Lot state machine: `bid`, `dropOut`, `pass`, `tick`, `sell`, `next`, host controls.
5. Bots: profiles, `consider`, notes.
6. UI: Home → Lobby → Auction room → Results, mobile-first.
7. Tests: rules + convex-test race cases; manual 1 human + 3 bots auction end to end.
8. README with run instructions and Cricsheet/attribution notes.

**Done when**: one person plus 3 bots finishes a 40-player auction on a phone-sized
screen; two browsers can bid against each other in the same room; tests pass.
