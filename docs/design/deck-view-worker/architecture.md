# deck-view-worker: the deck builds its view in a worker, so a ping answers while views build

Feature `deck-view-worker` · ticket `itm_8c7c61aa0bd5` · branch `design/deck-view-worker` from `origin/feat/deck-ui-keyboard-speed` 029dbeff ·
merge: none (`itm_9fa427b84f51`, other surface; thread `itm_b03207a4237b`) · grilling depth: forks, *assumed* (`itm_6a0e8987d067` closed by the deck with no answer after 20 min) · originating thread `itm_8362121c0a59` · builds on the Deck UI run's store snapshot (`docs/design/deck-ui-keyboard-speed/` A3), ADR 0024 (roster in daemon memory)

## Overview

- **What changes**: `GET /api/view`, which is everything Rune draws, is built on a worker thread. The daemon's main thread now only checks the request, hands it over and sends back the JSON the worker returns.
- **Why**: the user asked whether multithreading or asynchronous work would answer the concurrency ask. The prototype said yes.
- **What you'll notice**: on a real-size store with 20 views requested at once, a health ping or a 401 answers in under 100 ms. Today it can take about 0.5 s on this base, and took about 10 s before the snapshot. Views look exactly as they do now. If the worker dies or hangs, that one request gets a 503 and the next view builds.
- **Can it be undone**: yes, by reverting the feature PR. Nothing stored changes shape. The worker adds about 85 MB to the daemon.

## 1. Problem

The daemon builds each view on its main thread, so while views are being built every other request waits. The user measured a health ping at about 10 s under 20 view requests, on `main` before the Deck UI snapshot. They asked whether threads or async work would fix it, had a prototype tested (16-40 ms in-process, HTTP interleaving not measured), and want the view built in a worker.

## 2. Spec

| # | Behaviour | Evidence | Bar |
| --- | --- | --- | --- |
| 1 | `GET /api/view` is built on a worker thread. The main thread runs no `viewOf` and parses no store for it. | A test: after a write, the view shows the write, and the main thread's `snapshotParses()` has not moved. | 0 main-thread parses across 5 views |
| 2 | While views are being built, a cheap request answers at once. *practitioner: a Node performance engineer, who measures tail latency over real HTTP rather than event-loop delay* | `scripts/bench-deck.mjs --clients 20` on a copy of the real store: 20 concurrent views, 3 reps, pinging `/api/health` and an unauthorised `/api/view` (401) throughout. | worst health and worst 401 ≤ 100 ms (today 477 / 514 ms) |
| 3 | A write, or an agent heartbeat or a parked wait, that has been acknowledged shows in the next view. Nothing is stale. | A test: post an item, note an agent, then fetch the view. Repeat 100 rounds. | 100 / 100 |
| 4 | View throughput is no worse than the snapshot alone, and memory is bounded. *practitioner: the same engineer, who benches before and after on one machine in one sitting* | The same bench, `--root` on the base tree, then on the feat tree. RSS is read from `/api/health` after the 20 views. | views/s median ≥ 0.95 × before (before: 35.4-40.4, median 37.1); RSS ≤ 400 MB, after the 20 views and after an archive view (A3, the user's; in-process 179 MB) |
| 5 | A worker that dies or hangs does not take the deck down. | A test kills the worker mid-build. A second test runs a worker that never answers. | each request: a 503 JSON `{error}` within 1 s of the death, or within the build timeout for a hang; then the next view is 200 |
| 6 | The worker reads the store directory the daemon is using right now, not the one it had when the worker started. | A test: two temp decks, one after the other in one process, each view shows only its own items. | 2 / 2 |
| 7 | The worker never keeps a process alive. | `npm run test:quiet` exits by itself. A test closes the server after a view and the process ends. | exit 0, no timeout |

*Assumed, closed by the deck with no answer after 20 min, not the user's word*: build it, although the gap is now 0.5 s → 100 ms rather than 10 s (`itm_146ec39e877b`). The QA environment is a scratch daemon from the feat worktree on a store copy, never 4321 (`itm_3c997ab71273`).

## 3. Findings

**Measured** on a scratch daemon from 029dbeff, with a copy of `~/.claude/pilot/deck.json` (6.49 MB) and 20 concurrent `GET /api/view?screen=home` over HTTP, 3 reps:

- views/s 35.4-40.4.
- Worst `/api/health` 27-513 ms. Worst 401 27-514 ms.
- Daemon RSS 179 MB.
- With one view at a time, the worst ping is 27-35 ms.

The ticket's 10 s was `main`, before the snapshot. The prototype (`bench.mjs`, `bench-out.txt` in an earlier scratchpad) also ran against `main`. Its worker heap was 81-90 MB.

**What the design leans on**

- `deck/server-routes.mjs:197-204`: the `/api/view` route calls `viewOf(readDeck(), asked)` synchronously. `seeThread` runs first for `screen=thread`; it is a write. The file is 799/800 lines (`deck/test/facades.test.mjs`).
- `deck/view/reads.mjs:15-28`: `readDeck()` is the one read. The deck comes from `deckSnapshot()`, plus `listAgents()` and `heldWaits()` from `deck/agents.mjs:96,245`. Those two are main-thread memory (ADR 0024), so a fresh worker sees `{}`. The prototype's worker served an empty roster.
- `deck/store-snapshot.mjs`: stat-keyed, so a write by any thread or process changes the key. Every thread holds its own copy.
- `deck/store-core.mjs:157-185`: `readDeck()` can write. It migrates an old store (`backUp`, `writeDeck`) and recovers a corrupt one (`recoverStore`). A worker must not race main's writers there.
- Explorer sweep of the view's import tree:
  - Besides the roster, no runtime state is set on main. `crewSeen` is reached only by `lanesOf`, and the view calls `laneOf` and `runnableYellowOf`.
  - Nothing starts a timer, server or `process.on` handler at import.
  - `PILOT_DECK_DIR` and `PILOT_USAGE_FILE` are read per call, from `process.env`.
- `deck/testUtils.mjs:72-88`: `tempDeck` swaps `process.env.PILOT_DECK_DIR` inside one process, so a pooled worker with a copied env would serve another test's store.
- `deck/rune/src/live.rs:172-178`: a non-200 view puts Rune in its `Down` state until the next refetch. A 503 is handled; Rune needs no change.
- `scripts/bench-deck.mjs`: starts a scratch daemon on a store copy. It has no concurrent mode and no `--root`. Its parse counter is an `--import` preload, which workers inherit through `execArgv`.

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| `deck/view-pool.mjs` (new) | `viewReply(response, asked) -> Promise<void>`, `viewJson(asked) -> Promise<string>`, `createViewPool({ entry, timeoutMs }) -> { build, close }`, `ViewUnavailable` | worker start (lazy, unref'd, `SHARE_ENV`), the roster taken per job, the FIFO queue, the timeout, the respawn, the store-needs-a-writer retry | local-substitutable: a test passes a worker entry that hangs or exits (two adapters) |
| `deck/view/reads.mjs` | `readDeck(roster?) -> Reads` | the roster now comes in as an argument; it defaults to the main thread's own | in-process |
| `deck/store-core.mjs` read-only mode | `readOnlyStore(): void`; `StoreNeedsWriter` thrown by `readDeck` | the migration and recovery writes, refused in a worker | in-process |
| `scripts/bench-deck.mjs` | `--clients <n>`, `--root <tree>` | the concurrent load, the pings, RSS | local-substitutable (a scratch daemon) |

Deletion test: delete `view-pool.mjs` and the worker lifecycle, queue and timeout land in the route, in a file with one free line. Its depth is earned. `view-worker.mjs` is the pool's adapter and is not a seam of its own.

## 4. Ubiquitous language

- **View pool**: the worker or workers that build `/api/view`, and the queue in front of them.
- **View job**: one `/api/view` request as the pool runs it: the asked query plus the roster taken at request time.
- **Roster**: `listAgents()` and `heldWaits()`, which live in main-thread memory and travel with each view job.
- **Store snapshot**: as in GLOSSARY.md, one per thread.
- **Store needs a writer**: the worker's refusal to migrate or recover the store. Main's `readDeck()` does that, and the job retries.

## 5. Locked decisions

- **L1 A `node:worker_threads` worker, not a child process or async chunking.** `viewOf` is synchronous CPU work, so async gives nothing, and a child process doubles the memory, needs IPC and a lifecycle of its own. Rejected: a child process; slicing `viewOf` into yields.
- **L2 The worker returns JSON text, and main sends it unparsed.** Structured-cloning the view object back would cost main a deserialise per view. Rejected: posting the object.
- **L3 The roster is taken on main per view job** (ADR 0024 keeps it in daemon memory). Rejected: mirroring every heartbeat into the worker, which would be a second copy to keep in step.
- **L4 The worker shares main's environment (`SHARE_ENV`).** That serves spec 6 and `PILOT_USAGE_FILE` with no per-job field. Rejected: sending the directory with each job, which misses any other env read the view reaches.
- **L5 Each thread holds its own store snapshot.** With waits parked, a change costs two parses, one on each thread. The Deck UI bar "1 parse per change" now holds per thread, and the bench reports each thread separately. Rejected: main parses once and clones the deck to the worker, which costs main a 24 ms clone and gives back what L1 gained.
- **L6 The worker reads the store read-only.** A store that needs migration or recovery throws `StoreNeedsWriter`. Main's `readDeck()` then runs once and does the write, and the job retries once. Rejected: letting the worker write, which races main's writers.
- **L7 On failure, a 503 and a respawn.** A build has a 10 s timeout. On a timeout or a worker exit, every pending job answers 503 `{error}` and the worker is replaced on the next job. Rejected: building in-process as a fallback, which blocks main exactly when the worker is unwell.
- **L8 Before and after are measured with `--root`, not with a switch in the daemon.** Rejected: a `PILOT_DECK_VIEW_POOL=0` knob, which is code that ships only to serve a bench.
- **L9 `seeThread` stays on main, before the job is dispatched.** It is a write, and the job then reads it.
- **L10 The route change is line-neutral in `server-routes.mjs`** (799/800). The imports of `viewOf` and `readDeck` give way to `viewReply`, and line 203 becomes `return viewReply(response, asked)`. The pool sends both the 200 and the 503, so S2 never touches the route.

The run's ADR is `docs/adr/0238-deck-view-worker.md` (L1-L7), written by S1.

## 6. Assumed decisions

- **A1 One worker, started on the first view** (`itm_52f7856c2056`). Tradeoff: views/s at 20 clients stays near today's 37, with no gain from a second core, for about 85 MB rather than 170. Rejected: 2 workers, which roughly double views/s (prototype 4.9 → 10.8).
  Closed by the deck as "Assumed: 1 worker (no answer 20 min)"; not the user's word.
  Verdict: stands — one worker meets spec 2's bar at the least memory; no queued ticket needs more view throughput
- **A2 Only `/api/view` moves** (`itm_31963d8ce0d4`). The HTML deck's `/` and `/items` keep building on main. Tradeoff: an open HTML deck page can still hold a ping up for about 30-50 ms per build. Rejected: moving the HTML pages too, about one more slice in the render path and a 799-line file.
  Closed by the deck as "Assumed: Rune view only (no answer 20 min)"; not the user's word.
  Verdict: stands — the ticket's bench and bars are all on /api/view, the Rune deck's route; queued tickets touch other surfaces
- **A3 RSS ≤ 400 MB, user's (`itm_ad810249bdfb`)** after 20 home views, as spec 4 words it, and after an archive view too, which is now inside the bar (`itm_a2c4315a655d`; the bar was first assumed at 300 MB, then 350 MB). The measured in-process figure is 179 MB.
  Decided by the user, `itm_ad810249bdfb`; replaces "Closed by the deck as Assumed".
  Known, not a bar: one archive view (4.2 MB JSON) peaks at 349-361 MB on the tip against 235-236 MB on the base.
  Verdict: stands — the user's bar

## 7. Out of scope

- The HTML deck pages (A2), and every write route: a reply's POST still runs on main.
- Coalescing identical view jobs, and any change to how a view looks.
- Rune: its `Down` state on a 503 is kept as it is.
- The red base CI at 7906c32 (gate on ubuntu, macos and windows): named as a risk, not chased.
- Why the hand-offs of 2026-11-30 did not clear (`itm_9fa427b84f51`).

## 8. Slices

Width 2; longest stem 2

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | Rune's view comes from a worker (walking skeleton) | 1, 3, 6, 7 | `deck/view-pool.mjs` (new), `deck/view-worker.mjs` (new), `deck/view/reads.mjs`, `deck/server-routes.mjs` (line-neutral), `deck/test/view-pool.test.mjs` (new), `docs/adr/0238-deck-view-worker.md` (new) | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S1](slices/S1.md) |
| S2 | A sick worker costs one 503, never the deck | 5 | `deck/view-pool.mjs`, `deck/store-core.mjs`, `deck/test/view-pool-failure.test.mjs` (new), `deck/test/fixtures/view-worker-hang.mjs` (new), `deck/test/fixtures/view-worker-exit.mjs` (new) | S1 (`deck/view-pool.mjs`) | `pilot:typescript-reviewer`, `pilot:silent-failure-hunter` | [S2](slices/S2.md) |
| S3 | The bench shows a ping answering under 20 views | 2, 4 | `scripts/bench-deck.mjs` | S1 (`/api/view` served by the view pool, which its bars measure) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S3](slices/S3.md) |
| S4 | The view pool keeps up with the snapshot alone (added, found by S3's bench) | 4 | `deck/view-pool.mjs`, `deck/store-runs.mjs`, `deck/status.mjs`, `scripts/bench-deck.mjs`, `deck/test/view-pool-next.test.mjs` (new), `deck/test/fixtures/view-worker-next.mjs` (new), `deck/test/health-one-read.test.mjs` (new) | S2 (`deck/view-pool.mjs`), S3 (the bench its bars run) | `pilot:typescript-reviewer` | [S4](slices/S4.md) |

The ticket estimated 5 slices; this is 3, and S4 was added after S3's bench. The draft lines 1, 3 and the two implied lines all ride on the one route swap.

*red team:*

- **S1's first behaviour, walked against the files.** `server-routes.mjs:60-61` import `viewOf` and `readDeck` only for line 203 (grep: no other use). Swapping them for `viewJson` keeps the file at 799. `send` is already imported from `server-wait.mjs`.
- **Seam two slices each half-built.** S1 needs some failure path, or a worker exit would leave jobs pending forever. So S1 rejects pending jobs on `exit` (the route answers 500, as a throw does today). S2 owns the timeout, the 503 mapping and the respawn tests. S2's Interface names S1's `createViewPool` by reference.
- **A 503 with no owner.** As first cut, S2's 503 needed the route's catch in `server-routes.mjs`, S1's file and at 799 lines. `viewReply` in the pool now sends both answers, so S2 owns no route line.
- **The store-write race.** It sits in S2 (L6), not S1. The feat branch ships nothing between them, and any store opened by a daemon has already been migrated on main at boot, so the window is a corrupt file appearing while S1 alone is integrated.
- **A pooled worker in tests.** `tempDeck` swaps env inside a process. Without L4, view-route tests would read a deleted directory. S1's behaviour 3 pins it.
- **The bench's parse counter.** Workers inherit `--import`, so `parses/change` goes from 1 to 2 with waits parked. S3 splits it per thread (L5); otherwise the Deck UI bar reads as a regression.

## 9. Acceptance evidence

QA, on a scratch deck from the feat worktree (a copy of `~/.claude/pilot/deck.json`, `PILOT_DECK_DIR`/`PILOT_DECK_PORT`, `PILOT_DECK_NO_OPEN=1`; never 4321):

1. Rune pointed at the scratch deck draws the home, thread, items and archive screens as the base build does, including the agents pane with a live agent (1, 3).
2. Reply in Rune: the reply shows on the next refetch (3).
3. `node scripts/bench-deck.mjs --store <copy> --clients 20 --root <base tree>`, then with `--root <feat tree>`: worst health and worst 401 ≤ 100 ms; views/s ≥ 0.95 × before; RSS ≤ 400 MB, and again after one archive view (2, 4).
4. Kill the worker during a build (the S2 test, run on its own): one 503, and Rune's next refetch draws (5).
5. `npm run test:quiet` exits by itself (6, 7).

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | | | | – | 1, 3, 6, 7 |
| S2 | planned | | | | S1 | 5 |
| S3 | planned | | | | S1 | 2, 4 |
| S4 | planned | | | | S2, S3 | 4 |
| deck-view-worker | planned | feat/deck-view-worker | | | S1-S4 | 1-7 |
