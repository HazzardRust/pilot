# deck-never-blocks: nothing freezes the deck, and a freeze names its holder

Ticket `itm_e14fa8db939d`. Base `feat/edge-cases-in-plans` (7f65464f) on `origin`. **WIP draft**: no slice files, no `### 2.1 Edge cases` table, no verdicts, `check-slices` not run. Merge thread `itm_6ac6f30deea2` was open when this was written; if it takes itm_3b45f5ff2607 in, its 3 spec lines and about 3 slices are added.

## Overview

- **What changes**: The deck keeps answering while it checks which programs are running or asks git a question. If something still holds it up, its log says what and for how long.
- **Why**: The deck froze for 1.5 to 3 seconds, with nobody pressing anything.
- **What you'll notice**: Pages and presses stop hanging. For about two seconds after the deck restarts, a session that has ended can still show as live.
- **Can it be undone**: Two-way door: a revert restores the old behaviour. Nothing stored changes; it affects only the deck on this machine.

## 1. Problem

The user: "maybe its a datastructure problem - idc look into it. problem analyst. its a scaling problem." The deck serves every page from one thread. That thread waits while a child process runs, so every page waits too.

## 2. Spec (sharpened from the ticket; bars marked *a* rest on §6)

| # | Behaviour | Evidence and bar |
| --- | --- | --- |
| 1 | The daemon's main thread never reads the process list, whoever asks: the live check, the lander tick (60 s), the stalled-wait scan (5 min), the idle check, landing adoption at start. An unjudged run reads live, unremembered, until the read lands; the landing of the read judges it and repaints if it was dead. | Main-thread profile of a daemon start on a store copy with an unjudged run: `processTable` 0 ms on main (before 1498 ms). Test: a pid missing from the rows reads live and is judged again after a later read. |
| 2 | No git, taskkill or other child process holds the main thread, except calls on a short list, each measured under 100 ms and never on a timer *a*. | Static test over the daemon's import graph, plus a run-time test that records every synchronous call a driven daemon makes on main: 0 outside the list. |
| 3 | A hold over 200 ms leaves one line in `deck.log` with its holder (route, tool, timer or change source) and its ms; a hold no marked point covers is logged as `unnamed`. | Test: a 300 ms busy handler at each dispatch point gives its name and ms. Store copy: the bench's slowest press names its holder. |
| 4 | No stall over 1 s. | `bench --press --presses 10` on a store copy with an unjudged run and a due lander: health max under 700 ms (before 1.761 and 1.778 s live, 1.4-1.5 s on the copy). |

## 3. Findings (read at 7f65464f)

**The ticket names one reader of the process list; the daemon has six.** `deck/procs.mjs:31` runs PowerShell synchronously, and it is reached from:

| Reader | When | Acts on it |
| --- | --- | --- |
| `hostTable`, `deck/runs.mjs:226` | first question about a run this daemon did not see register | see the live-answer table below |
| `landerOwner`, `deck/lander.mjs` (`reconcileLanders`, `ensureLander`) | every 60 s while a recorded lander is alive that this daemon did not start (after a restart) | kills a hung lander; starts a second when `gone` |
| `reapStalled`, `deck/daemon.mjs:298` | every 5 min, always | stops a process tree |
| `holdIdle`, `deck/idle.mjs` | each minute once 10 min pass with no request | closes the deck |
| `adoptLandings`, `deck/landing.mjs:383` | daemon start, when a landing is stored running | adopts it or marks it interrupted |
| `follow`'s limit, `deck/landing.mjs:363` | 40 min into an adopted landing | stops its tree |

The view worker (`deck/view-worker.mjs`) reads its own second copy of the list, since `vouchFor` (`runs.mjs`) fills only main's map.

**Who acts on a wrong "live".** Every run is vouched for as it registers, so only runs older than the daemon are unjudged, and `armHandoffs` (`server-wait.mjs:387`) asks about all of them at start. The window is the daemon's first ~2 s.

| Caller | Effect of a dead run read as live |
| --- | --- |
| `removeDeck` (`store-core.mjs:655`) | refused; press again |
| `registerRun` (`store-runs.mjs:484`) | a dead run kept until the next register |
| `/switch` (`server-routes.mjs:435`) | the switch stays pending instead of completing; it can be cancelled |
| `/api/runs`, tabs, history | shown live until the repaint |
| `reapStalled` | first runs at 5 min; it needs the run's pid in its own fresh rows |
| `scripts/update.mjs:115` | a CLI: must pass the synchronous table itself, or it would always read live |

`deck/agents.mjs`'s `isLive` is a different function (the roster). The logbook counted it as a caller; it is not one.

**Measured blocking calls** (read-only, this worktree, 3 runs each; 9 daemons and 9 waits were running; script lost with the scratchpad):

| Call | ms | Reached by |
| --- | --- | --- |
| `processTable` | 770-964; 1814-2181 in a later probe | above |
| `assertOnPilotTip` (`lineage.mjs`) | 1249-1383 | every gate1 post |
| `assertTested` | 282-335 | every gate1 post |
| `cleanOnPilot` (`gate2-base.mjs`) | 277-319 | every gate2 post |
| `checksRefusal` (`gate2-checks.mjs`) | 120-161 | every gate2 post |
| `featureChangedNames`, `planAt` (`gate2-evidence.mjs`) | 64-75, 54-62 | gate2 post, inside the store write in `store-items.mjs:174`; 30 s limit |
| `killTree` (`platform.js`) | 150-173 | landing, PR-write and prune timeouts; stalled-wait stop |
| `runWorktrees` (`closing-report.mjs:243`) | 91-110 | closing report |
| `pilotBranch` in `driftOf` (`recut.mjs:180`) | 66-71 | co-pilot grant, after a landing |
| `isBypassed` (`run-env.mjs:91`) | 56-60 | Start press, only when a repository is opted in |
| `smartAppControl` (`rune-bin.mjs`) | 27-38, 5 s limit | opening the window on registration |
| `recreate` (`landing.mjs`) | **unconfirmed**; includes a `git fetch`, 60 s limit per step | Sign off when the worktree is gone |

So one gate1 post holds the deck about 1.7 s, and one gate2 post about 0.6 s.

**Imported, not called by the daemon**: `tickets.mjs:148` and both hosts (the daemon uses only `queueView`), `gc.mjs:74`, `launcher.mjs:42`, `merge-generated.mjs:137`, `worktree-remove.mjs:27`, `shell-write-guard.js:345`, `test-ledger.mjs` spawns, `select-tests.mjs:120`.

**Probe**: the same synchronous functions run in a new worker thread left main's largest delay at 14-18 ms while `processTable` took 1.8-2.2 s and `assertOnPilotTip` 0.7 s. Creating the worker cost main 1-4 ms.

**Probe**: most route work runs after the body is read, so timing a route to its first `await` misses it. A mark set at the request and again on its `end` event named a 300 ms handler correctly among three concurrent posts.

**Bench base** (7f65464f, 6.13 MB store copy): rune-thread median 498 ms, max 720; health max 444; parses/press 2. The bench drops landings and starts pinging after the daemon is up, so it does not show line 1's freeze until it seeds an unjudged run and a due lander.

**Line bars (800)**: `server-routes.mjs` 795, `server-tools.mjs` 797, `server-wait.mjs` 799, `runs.mjs` 799. Edits there are line-neutral or move code out.

**Shared files**: deck-media has `server-routes`, `server-tools`, `closing-report`, `store-items`, `README`, `scripts/bench-deck.mjs`; deck-message-events has `server-tools` (branch diff; its plan also names `lander.mjs`); self-right has `daemon.mjs`, `lander.mjs`, `host-github.mjs`, `gate2-evidence.mjs`, `README`. This plan does not edit `host-github.mjs`.

### Seams (planned)

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| `deck/off-main.mjs` (new), entry `deck/off-main-worker.mjs` | `offMain(job, ...args): Promise` | one worker thread per job, a fixed job table, `DeckRefusal` carried across, the time limit | local-substitutable |
| `deck/liveness.mjs` (new, moved out of `runs.mjs`) | `isLive`, `liveRuns`, `vouchFor`, `verdictsNow`, `useVerdicts` | the rows, one read at a time, the 60 s retry, judging on landing | in-process |
| `deck/gate-reads.mjs` (new) | `gateReads(args, opts)` | lineage, tested, clean, checks, changed names, plan text, worktrees left | local-substitutable (git) |
| `deck/hold-log.mjs` (new) | `mark(name)`, `held(name, fn)` | segments, the 200 ms bar, the `unnamed` line | in-process |

## 5. Design decisions so far (not yet locked or posted)

- **Worker thread per blocking job**, not a rewrite to asynchronous git: the synchronous functions stay as they are for the CLI. Follows ADR 0238. Rejected: `execFile` at every site, which rewrites code the CLI shares.
- **Rows over 10 s old decide nothing.** The ticket's "answers the last rows it holds" could remember a wrong "live" for a reused pid (#252). Instead a miss answers live, unremembered, and the landing read judges every run asked about meanwhile; otherwise a question asked every 11 s would never be answered.
- **Main judges, the view worker is told**: verdicts travel with each view job, beside the roster, so the worker never reads the list.
- **Lander tick runs twice**: once with no table (today's `unknown`: no kill, no second lander), then again with fresh rows if it asked. `ensureLander` outside the tick leaves a live, unheard pid to the tick, up to 60 s.
- **Landing adoption reads the list before the port is bound**, only when a landing is stored running. Read after, a press in those 2 s could be marked interrupted by the sweep. Cost: that start is about 2 s later.
- **Idle check** looks again at the last request and landings after its read.
- **Gate posts**: git runs in `runTool` before the store write; `callTool` stays synchronous and takes the reads as `deps`. A git repository with no reads is refused, never skipped. The verdict comparison stays on main, after the wait; a ticket whose base changed meanwhile is refused with "post again".
- **Recreating a worktree**: the landing is stored running before the wait, so a second Sign off queues behind it and the idle check counts it. Other landings stay synchronous up to the spawn.
- **killTree**: the landing settles only after the stop finishes, so the next queued landing never starts beside a dying one.
- **The list** (`isBypassed`, `smartAppControl`): under 100 ms measured, never on a timer. Import-only entries are proved by the run-time test, so the list cannot pass everything.

## 6. Assumed decisions to post (none posted yet)

- **A1** (functionality) Where QA runs. Default: a scratch deck on a store copy on this machine.
- **A2** (functionality) A run that ended before a deck restart shows as live for about 2 s.
- **A3** (technical) The list's bar: 100 ms, never on a timer.
- **A4** (functionality) After a restart, a lander whose pid was reused is replaced within 60 s, not at once.

## 7. Out of scope

Store size (itm_96718ce3f08a). Landing-script numbering (itm_7c670d46a26d). File-lock sleeps in `atomic-write.js` and `deck-secret.js`: not child processes; line 3 names them if they hold.

## 8. Draft cut (6 slices; width and stem not computed by `check-slices`)

| Slice | Spec | Main files | After |
| --- | --- | --- | --- |
| S1 A run's live check never freezes the deck | 1 | `off-main*.mjs`, `liveness.mjs`, `runs.mjs`, `view-pool.mjs`, `view-worker.mjs`, `store-runs.mjs`, `scripts/update.mjs` | – |
| S2 The deck's timers and start read the list off main | 1 | `daemon.mjs`, `lander.mjs`, `idle.mjs`, `stalled-waits.mjs`, `landing.mjs` | S1 (`offMain`) |
| S3 Posting a gate or closing report never freezes the deck | 2 | `gate-reads.mjs`, `server-tools.mjs`, `lineage.mjs`, `gate2-evidence.mjs`, `store-items.mjs`, `closing-report.mjs` | S1 (`offMain`) |
| S4 Recreating a worktree or stopping a child never freezes it | 2 | `landing.mjs`, `recut.mjs`, `pr-writes.mjs`, `run-prune.mjs` | S2 (`landing.mjs`) |
| S5 A freeze names its holder | 3 | `hold-log.mjs`, `slow-read.mjs`, `daemon.mjs`, `server-routes.mjs`, `server-wait.mjs`, `server-tools.mjs`, `off-main.mjs` | S2 (`daemon.mjs`), S3 (`server-tools.mjs`) |
| S6 A new blocking call fails the suite, and the bench proves the bar | 2, 4 | the two tests, `queueView` moved out of `tickets.mjs`, `scripts/bench-deck.mjs` | S4 (its calls gone), S5 (holder lines) |

Risk to size: S3 changes the tests that post gates through `callTool` on a real repository (about 10 files), and may pass 400 lines.
