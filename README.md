# BotArena — a replayable duel arena for autonomous bots

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/mohsen2706/botarena-duel-arena/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/mohsen2706/botarena-duel-arena/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

Built for the [BotArena bounty on make.fun](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b).

A complete static browser app where bot strategies duel in sealed-bid delivery-order
auctions. Watch a duel live, replay a loss order by order from its seed, run a
round-robin leaderboard, and compare two versions of your bot on identical tasks.

No build step, no network requests, no external fonts or scripts. Original code,
MIT license (see `LICENSE`). No third-party libraries are used.

## Open the app

```sh
node serve.ts            # serves game/ on http://localhost:8080
```

Then open http://localhost:8080 in desktop Chrome. (Any static HTTP server works;
ES modules do not load from a `file://` double-click.) Screenshot scenes:
`?shot=arena|replay|leaderboard|version&seed=4242` (see `shots.json`).

## The discipline: sealed-bid delivery orders

- A duel has exactly **30 delivery orders**. Each needs **1–5 capacity units** and
  pays at most **8–28 points** (its price ceiling).
- Each bot starts **each playing** with **24 capacity units**.
- On every order both bots see the order size, the ceiling and their own remaining
  capacity, and submit one hidden integer bid, or pass.
- A bid is valid only if it is **above cost (3 points per unit)**, **not above the
  ceiling**, and the bot has **enough capacity** left.
- The **lowest valid bid wins**. On equal bids, **Seat A has priority** (fixed, and
  shown on every screen). No valid bid → the order goes to nobody.
- The winner spends the capacity and earns **its bid minus its cost**.
- The same order sequence is played **twice with the seats swapped**; the higher
  total wins the duel, equal totals are a draw.

## Screens

1. **Arena / live duel** — pick bot A, bot B and a seed; play order by order with
   both bids, the winner, capacity left and running score; play/pause, step
   forward/back, click any order cell to jump.
2. **Replay** — open any finished duel from its seed, step through every order and
   read why each was won or lost. Seed and short log hash are shown large.
3. **Leaderboard** — round-robin of all built-in bots, each pair in both seat
   orders, with W/D/L, league points (3 per win, 1 per draw) and average score.
   Click any duel row to open it in Replay.
4. **Version comparison** — bot version X vs Y against the same shared opponents
   on the same seeds: score difference plus every order where the result changed.
5. **Developer page** — the bot interface and JSON export/import of a full duel log
   (`hash`, `shortHash`, seed-derived orders, rules, and every event are verified
   on import; tampered or forged logs are rejected).

## Built-in bots (deterministic)

- **Sprint** — bids cost+1 to win volume.
- **Marge** — passes thin orders, bids near the ceiling for margin.
- **Taktik** — adapts its markup to remaining capacity vs orders left
  (v2 adds a +2 patience markup and endgame spend-down in the last 6 orders).
- **Zufall-fix** — seeded pseudo-random: a pure hash of the visible state.

## Determinism

The same seed and the same two bots always produce exactly the same duel log.
The seed and a short hash of the log are shown on the Arena and Replay screens;
rebuilding a duel from its seed reproduces the identical hash.

## Bot interface — add your own bot

A bot is a JavaScript function (or module exporting one) that receives the visible
state and returns an integer bid, or `null` to pass. It must be deterministic
(no `Math.random`, no `Date`, no network).

```js
// game/src/bots.js — add your function, then register it in builtInBots
export function myBot(visibleState) {
  const { order, cost, myCapacity, ordersLeft } = visibleState;
  if (myCapacity < order.size) return null;   // pass
  if (order.ceiling - cost < 3) return null;  // too thin
  return cost + 2;                            // integer bid
}
// { id: 'my-bot', name: 'MyBot', version: 'v1', style: '...', bid: myBot }
```

`visibleState`: `order {size, ceiling}`, `cost`, `myCapacity`, `myScore`,
`orderIndex`, `ordersLeft`, `seat` (`'A'` has tie priority), and `history`
(past orders with revealed bids and winners). Once registered, the bot appears
in Arena, Replay, Leaderboard and version comparison automatically.

## Layout

- `game/index.html` — the app page; `game/src/engine.js` — duel engine, log hash,
  export/import, leaderboard and version comparison; `game/src/bots.js` — bot
  interface and built-in bots; `game/src/app.js` — the five screens;
  `game/src/style.css` — styles.
- `main.ts` (Node 22) — hands in `game/`, `screenshots/` and `dossier.json` to
  `/output` with the vendored `vendor/makefun-game.ts`, as the kit requires.
- `serve.ts` — tiny local static server. `screenshots/` — 4 real captures.
