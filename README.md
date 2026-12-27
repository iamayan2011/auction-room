# Paddle Up — free cricket auction room (v0.1)

Friends join with a link, each runs a franchise with a purse and squad rules, and they raise paddles live while an
auctioneer calls the price. Empty seats are filled by AI owners with their own personalities.

See [PLAN.md](PLAN.md) for scope, decisions and open questions.

## Run it

```bash
pnpm install
CONVEX_AGENT_MODE=anonymous pnpm dev   # local Convex backend + Vite on http://localhost:5173
```

The first run creates a local Convex deployment (no account needed) and writes `.env.local`.
To link a cloud Convex project instead: `npx convex dev` (log in when asked) and remove `CONVEX_AGENT_MODE`.

To try it on your phone over Wi-Fi you need a backend the phone can reach. The simplest way is a Convex cloud dev
deployment (`npx convex dev`), then open `http://<your-laptop-ip>:5173`.

## Test

```bash
pnpm test        # rules unit tests + convex-test state machine, incl. a full 65-lot AI auction
pnpm typecheck
```

## How it works

- **Convex only.** Mutations are serializable transactions; `useQuery` pushes state to every client; the scheduler
  runs the hammer. The server stores one `endsAt` + `version` per lot; stale ticks are ignored.
- **Duel format.** At most two teams bid at once. Entry window (15 s) → duel turns (10 s) → sold / unsold. Pass for
  an early hammer. Bids are compare-and-set on the exact next ladder amount, with idempotent `clientBidId`.
- **Rules as pure functions** in `shared/rules.ts`, shared by mutations, UI (greyed-out paddle) and bots.
- **AI owners (v1, deterministic)** run server-side in `convex/bots.ts` and use the same bid path as humans. Each has
  a persona (aggression, role/spin/pace/overseas biases, spending style), budget pacing and squad-balance rules.
  "AI talk" shows their reasoning.
- **Auctioneer** lines are derived on the client from state changes (Web Speech API + Web Audio SFX).

## Layout

```
convex/    schema, engine (lot state machine), lots, rooms, bots, guests, sync
shared/    rules.ts (ladder, reserve, eligibility, valuation, bot limits), players.ts (starter catalog)
src/       React app: Home, Room → Lobby / Auction / Results
tests/     vitest + convex-test
```

## Data

The starter catalog is 65 hand-curated players with approximate ratings. Planned: Cricsheet ball-by-ball (ODC-BY) +
Wikidata (CC0) pipeline. No player photos, team logos or league marks are used.

Ball-by-ball data (planned) from Cricsheet (cricsheet.org), ODC-BY.
