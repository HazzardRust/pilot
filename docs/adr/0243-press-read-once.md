---
status: proposed
date: 2026-12-03
tags: [deck, store, speed]
supersedes: []
superseded_by: []
paths: [deck/server-routes.mjs, deck/view/thread.mjs, deck/crew-settle.mjs, deck/view/reads.mjs, scripts/bench-deck.mjs, docs/design/press-read-once/architecture.md]
---
# A press's page refetches read the shared store snapshot once

We decided that every read a press sets off on the daemon's main thread (GET `/`, `/items`, `/thread/<id>`, `/api/view`'s `seeThread` and the change's `settleCrew`) takes the shared, deep-frozen `deckSnapshot()` once and builds every list from it, while every writer keeps its own fresh read. This extends ADR 0236 L5 from the view and the parked waits to the page routes.

## Context

With four clients open, one press made about twelve whole-store parses on the main thread (about 86 ms each on a 7 MB store): the home and thread pages each read the store four or five times, `/items` twice or three times, and the Rune thread view's notice check and the crew settle once more each. The press result showed late and `/api/health` stalled up to 1.5 s. The problem analyst confirmed by experiment that a stat-keyed read cut press-to-done and health max by 40 % or more.

## Decision

- **L1** Readers on the press path share `deckSnapshot()`; writers keep a fresh `readDeck()`. `seeThread` checks the notice on the snapshot and clears it by `clearNotice`; `settleCrew` takes its items from the snapshot and closes each one by `resolveItem`, which writes on its own read.
- **L2** Each page route takes one deck. GET `/` uses `view/reads.mjs`' `readDeck()`, so the home page and the Rune home read alike. `/items` and `/thread/<id>` take `deckSnapshot()` once and derive `listRuns(deck)`, `decksOf(deck)` and `addedOf(deck)`.
- **L3** A thread page whose item carries a notice clears it with `clearNotice` (a write), announces, then takes one fresh snapshot to render. It never deletes from the snapshot, which is frozen and would throw.
- **L4** `deck/server-routes.mjs` and `deck/server-wait.mjs` stay at or under 800 lines: each slice shortens the comments on the lines it rewrites rather than moving routes out for line count alone.

## Alternatives considered

- **A per-pass or stat-keyed cache inside `readDeck`**: rejected. It hands the frozen deck to writers, and the analyst's probe of it answered "500 Cannot assign to read only property 'seq'".
- **Pointing `listItems()` at the snapshot**: rejected. Some sixty callers include writers that mutate what it returns.
- **Rendering a notice-less copy of the item**: rejected. It breaks the `items.includes(item)` identity the thread nav and the archived flag use.
- **Moving the page routes to a new module to free lines**: rejected. A fold of about 200 moved lines whose only purpose is the line bar.

## Consequences

- One press with four clients costs the writer's read plus one shared parse on the main thread; `scripts/bench-deck.mjs --press` measures it.
- Every renderer the page routes call now runs over a frozen deck, so a renderer that sorts or changes what it is handed throws rather than corrupting the next reader's view. They already sort copies, as the Rune views in the worker do.
- A revert restores the per-call reads; nothing stored changes shape.
