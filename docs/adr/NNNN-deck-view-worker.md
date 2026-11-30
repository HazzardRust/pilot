---
status: proposed
date: 2026-11-30
tags: [deck, daemon, view, worker, speed, store]
supersedes: []
superseded_by: []
paths: [deck/view-pool.mjs, deck/view-worker.mjs, deck/view/reads.mjs, deck/server-routes.mjs, deck/store-core.mjs, docs/design/deck-view-worker/architecture.md]
---
# The deck's view is built on a worker thread that never writes the store, and a sick worker costs a 503, never an in-process build

We decided:

- `GET /api/view` is built on a `node:worker_threads` worker, and the main thread only checks, dispatches and sends the JSON text it gets back.
- The worker reads the store read-only, and main does any migration or recovery write.
- A worker that dies or hangs answers its jobs with a 503 and is replaced on the next job, with no fallback to building on the main thread.

## Context

The daemon built every view on its main thread, so while views were being built every other request waited. With the Deck UI run's store snapshot (ADR NNNN-deck-ui-keyboard-speed), 20 concurrent views on a copy of the real store (6.49 MB) still held a health ping or a 401 for up to about 0.5 s. Before the snapshot the figure was about 10 s.

`viewOf` is synchronous CPU work, so only another thread takes it off main. The view reads two things only main holds: the agent roster and the parked waits, which live in daemon memory (ADR 0024). The store read itself, `readDeck()`, can write: it migrates an old store and recovers a corrupt one.

## Decision

- **L1** The view is built on a `node:worker_threads` worker, one, started on the first view (A1), building one view job at a time in arrival order. The pool lives in `deck/view-pool.mjs` and the worker's entry in `deck/view-worker.mjs`. The worker is ref'd only while a job is in flight, so an idle worker never keeps the daemon or a test process alive.
- **L2** The worker returns the view as JSON text, and main sends it without parsing it.
- **L3** Main takes the roster, `listAgents()` and `heldWaits()`, at request time and sends it with each view job.
- **L4** The worker shares main's environment (`SHARE_ENV`), so it reads the store directory in use now.
- **L5** Each thread holds its own store snapshot. With waits parked, a change costs one parse per thread.
- **L6** The worker never writes the store. Under `readOnlyStore()`, a read that would migrate or recover throws `StoreNeedsWriter`. Main's `readDeck()` then runs once and does the write, and the job retries once.
- **L7** A build has a 10 s timeout. On a timeout or a worker exit, every pending job answers 503 `{ error }`, and the next job starts a fresh worker. No view is ever built on main as a fallback.
- **L9** `seeThread`'s write stays on main, before the job is dispatched.
- **L10** The route change in `deck/server-routes.mjs` (799/800 lines) is line-neutral. `viewReply` in the pool sends both the 200 and the 503.

## Rejected

- **A child process.** It doubles the memory, needs IPC and a lifecycle of its own, and gains nothing over a thread for synchronous CPU work.
- **Async chunking of `viewOf`.** It is one synchronous computation, and yields would only spread the block.
- **Posting the view object back.** Structured-cloning it would cost main a deserialise per view.
- **Mirroring the roster into the worker on every heartbeat.** That is a second copy to keep in step.
- **Sending the directory with each job in place of `SHARE_ENV`.** It misses any other environment read the view reaches.
- **Main parses once and clones the deck to the worker.** The 24 ms clone on main gives back what the worker gained.
- **Letting the worker migrate or recover the store.** It races main's writers on `deck.json`.
- **An in-process fallback when the worker fails.** It blocks main exactly when the worker is unwell.

## Consequences

- A health ping or a 401 no longer waits behind a view: on a copy of the real store under 20 concurrent views, the bar is 100 ms.
- The daemon carries one worker, about 85 MB. The bar is RSS ≤ 300 MB after 20 views (A3).
- With waits parked, a change is parsed twice, once per thread. The Deck UI bar "1 parse per change" now holds per thread.
- The HTML deck's `/` and `/items` still build on main (A2).
- A failed build shows in Rune as one refetch in its `Down` state.
