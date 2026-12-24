# deck-never-blocks: nothing freezes the deck, and a freeze names its holder

Ticket `itm_e14fa8db939d`. Base `feat/edge-cases-in-plans` (7f65464f) on `origin`; feature PR target `hazzardrust-pilot`. Merge thread `itm_6ac6f30deea2`: no answer from the user, so nothing was merged (*assumed*) and itm_3b45f5ff2607 stays its own ticket. This plan is 6 slices.

## Overview

- **What changes**: The deck keeps answering while it checks which programs are running or asks git a question. If something still holds it up, its log says what and for how long.
- **Why**: The deck froze for 1.5 to 3 seconds, with nobody pressing anything.
- **What you'll notice**: Pages and presses stop hanging. For about two seconds after the deck restarts, a session that has ended can still show as live.
- **Can it be undone**: Two-way door: a revert restores the old behaviour. Nothing stored changes; it affects only the deck on this machine.

## 1. Problem

The user: "maybe its a datastructure problem - idc look into it. problem analyst. its a scaling problem." The deck serves every page from one thread. That thread waits while a child process runs, so every page waits too.

## 2. Spec

| # | Behaviour | Evidence and bar |
| --- | --- | --- |
| 1 | The daemon's main thread never reads the process list, whoever asks: the live check, the lander tick (60 s), the stalled-wait scan (5 min), the idle check, landing adoption at start, `Land again`. An unjudged run reads live, unremembered, until the read lands (*assumed A2*); the landing of the read judges it and repaints if it was dead. | Main-thread profile of a daemon start on a store copy with an unjudged run: `processTable` 0 ms on main (before 1498 ms). Test: a pid missing from the rows reads live and is judged again after a later read. |
| 2 | No git, taskkill or other child process holds the main thread, except calls on a short list, each measured under 100 ms and never on a timer (*assumed A3*). A gate or report is still judged by the same rules, against the ticket as it stands when it is stored. | A test over the daemon's import graph, and one that records every synchronous call a driven daemon makes on main: 0 outside the list of 2. |
| 3 | A hold over 200 ms leaves one line in `deck.log` with its holder (route, tool, timer or finished job) and its ms; a hold no marked point covers is logged as `unnamed` (practitioner: an on-call engineer, who wants the holder named when it happens, not a profile a day later). | Test: a 300 ms busy handler at each dispatch point gives its name and ms. Store copy: the bench's slowest press names its holder. |
| 4 | No stall over 1 s (practitioner: a performance engineer, who measures the worst ping on real data, not the mean). | `bench --press --presses 10` on a store copy with an unjudged run and a live recorded lander: health max under 700 ms (before 1.761 and 1.778 s live, 1.4-1.5 s on the copy). |

### 2.1 Edge cases

| # | Spec | Category | Case | Where it shows | What it says | What they can do next | Slice | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E1 | 1 | failure halfway | The process list cannot be read, or gives no answer in 30 s (today it has no limit) | tabs and history | the run stays live, as today | nothing; asked again after 60 s | S1 | test |
| E2 | 1 | interrupted mid-action | A session ended before the deck restarted | its tab | live for about 2 s, then ended | wait for the repaint; a refused close of its tab goes through on a second press | S1 | test |
| E3 | 1 | more than one at once | The live check, the lander tick and adoption all want the list at start | nothing to see | one read answers all three | nothing | S1, S2 | test |
| E4 | 1 | more than one at once | A Sign off is pressed while the start-up read is out | the gate2 thread | `landing started in <worktree>`, never `landing interrupted` | nothing | S2 | test |
| E5 | 1 | interrupted mid-action | A request or a landing arrives while the idle check reads | the deck | it stays open | carry on | S2 | test |
| E6 | 1 | old data or an older version | A lander recorded before the restart, its number now another program's | the gate2 thread | the landing starts within 60 s (A4) | wait a minute | S2 | test |
| E7 | 1 | failure halfway | The list cannot be read while a landing from the last deck is stored running | the gate2 thread | `landing interrupted: the deck restarted; check your pilot branch on origin`, as today | check the branch, then the lander lands again | S2 | test |
| E8 | 2 | more than one at once | The ticket's run base, verdicts or plan change while git reads for its gate | the poster's refusal | `<ticket> changed while its post was checked; post again` | post again | S3 | test |
| E9 | 2 | more than one at once | A blocking question is posted while a gate is being checked | the gate poster's refusal | today's refusal naming the question, since that check runs at the store write | settle the question, post again | S3 | test |
| E10 | 2 | failure halfway | Git gives no answer in 5 s on a gate1 | the poster's refusal | `git did not answer on a gate1's branch <branch> within 5 s; post again`, as today | post again | S3 | test |
| E11 | 2 | interrupted mid-action | The deck closes while a gate is being checked | the poster's tool error | the deck did not answer; nothing is stored | post again | S3 | look |
| E12 | 2 | repeated | `Land again` sent twice before the first is applied | the second sender's refusal | `<gate2> has no refused landing to land again from (it is running); nothing run` | nothing: the first is landing | S3 | test |
| E13 | 2 | more than one at once | A second Sign off in the repository while a worktree is recreated | its gate2 thread | `landing queued behind <gate2>` | nothing: it starts when the first settles | S4 | test |
| E14 | 2 | failure halfway | The recreate is refused (branch moved, remote dead) | the gate2 thread | today's `NOT landed: ...; nothing run`; the queued one starts | what the line names | S4 | test |
| E15 | 2 | interrupted mid-action | The deck restarts while a worktree is recreated | the gate2 thread | `landing interrupted: the deck restarted; ...` | the lander lands it again | S4 | test |
| E16 | 2 | at and past a limit | A landing is stopped at its time limit, and closes before the stop reports back | the gate2 thread | `NOT landed: timed out after <n> min`, once, never `was killed` | read the line; the lander retries | S4 | test |
| E17 | 3 | at and past a limit | A hold of 199 ms, and one of 201 ms | `deck.log` | nothing; then one line | read the name | S5 | test |
| E18 | 3 | unsupported input | A request for an unknown route or tool holds the deck | `deck.log` | the name `other`, never the request's text | report it | S5 | test |
| E19 | 3 | more than one at once | Three requests in one hold | `deck.log` | one line, naming the longest of the three | read the name | S5 | test |
| E20 | 4 | old data or an older version | The bench runs on a store copy holding signed gates | the bench's output | no lander and no landing starts from the copy | nothing | S6 | test |

## 3. Findings (read at 7f65464f)

**The ticket names one reader of the process list; the daemon has seven.** `deck/procs.mjs:31` runs PowerShell synchronously, and it is reached from:

| Reader | When | Acts on it |
| --- | --- | --- |
| `hostTable`, `deck/runs.mjs:226` | first question about a run this daemon did not see register | see the live-answer table below |
| `landerOwner`, `deck/lander.mjs` (`reconcileLanders`, `ensureLander`) | every 60 s while a recorded lander is alive that this daemon did not start (after a restart) | kills a hung lander; starts a second when `gone` |
| `reapStalled`, `deck/daemon.mjs:298` | every 5 min, always | stops a process tree |
| `holdIdle`, `deck/idle.mjs` | each minute once 10 min pass with no request | closes the deck |
| `adoptLandings`, `deck/landing.mjs:383` | daemon start, when a landing is stored running | adopts it or marks it interrupted |
| `follow`'s limit, `deck/landing.mjs:363` | 40 min into an adopted landing | stops its tree |
| `landingReply`, `deck/landing-replies.mjs:79` | a `Land again` while the last land's pid is alive, inside the store write | refuses a second land |

The view worker (`deck/view-worker.mjs`) reads its own second copy of the list, since `vouchFor` (`runs.mjs`) fills only main's map.

**Who acts on a wrong "live".** Every run is vouched for as it registers, so only runs older than the daemon are unjudged, and `armHandoffs` (`server-wait.mjs:387`) asks about all of them at start. The window is the daemon's first ~2 s.

| Caller | Effect of a dead run read as live |
| --- | --- |
| `removeDeck` (`store-core.mjs:655`) | refused; press again |
| `registerRun` (`store-runs.mjs:484`) | a dead run kept until the next register |
| `/switch` (`server-routes.mjs:435`) | the switch stays pending instead of completing; it can be cancelled |
| `/api/runs`, tabs, history | shown live until the repaint |
| `reapStalled` | first runs at 5 min; it needs the run's pid in its own fresh rows |
| `scripts/update.mjs:115` | none: a CLI keeps the synchronous read (L3) |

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

**No limit on the list read**: `defaultRun` in `deck/procs.mjs` passes no `timeout`, so a hung PowerShell would freeze today's deck for good. Every other job's git or taskkill has its own limit, except `runWorktrees` (closing report), where a hang now holds that one post alone.

**Precedent for judging after a wait**: `deck_ticket replan` already reads git asynchronously and then compares the stored plan again (`server-tools.mjs`, "it was re-cut again while its plan was read").

**Overlaps with runs in flight.** The slice that lands second takes the other's lines and reruns S6's two tests, which fail on any new synchronous call.

| Run | State | Shares |
| --- | --- | --- |
| feat/deck-message-events, feat/deck-media | build first | `server-tools.mjs`, `server-routes.mjs`, `closing-report.mjs`, `store-items.mjs`, `scripts/bench-deck.mjs`, `deck/README.md` (S3, S5, S6) |
| design/self-right | planned, 9 slices | `daemon.mjs` (its S1, S4; here S1, S2, S5), `lander.mjs` (its S5 exports `landerOwner`'s rule; S2 leaves that function as it is), `gate2-evidence.mjs` (its S8; not edited here). Its scan and landing are child processes of the deck and must start with `spawn`, never a synchronous call |

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| `deck/off-main.mjs` (new), entry `deck/off-main-worker.mjs` | `offMain(file, fn, ...args)`, `readTable()` | one worker thread per job, `DeckRefusal` carried across, one list read shared by all who ask at once | local-substitutable |
| `deck/liveness.mjs` (new, moved out of `runs.mjs`) | `isLive`, `liveRuns`, `vouchFor`, `judgeOffMain`, `verdictsNow`, `useVerdicts` | the rows, the 60 s retry, judging when a read lands | in-process |
| `deck/gate-reads.mjs` (new) | `gateAsk`, `readGate`, `gateReads` | lineage, tested, clean, checks, changed names, plan text, worktrees left, the `Land again` list read | local-substitutable (git) |
| `deck/landing.mjs` | `startLanding`, `watch`, `recreate` | the stored state across a wait, the stop before the settle | local-substitutable |
| `deck/hold-log.mjs` (new) | `mark(name)`, `held(name, fn)` | segments, the 200 ms bar, the `unnamed` line | in-process |

## 4. Ubiquitous language

- **Hold**: a stretch in which the deck's main thread runs one thing and answers nothing else.
- **Holder**: the route, tool, timer or finished job a hold is charged to.
- **Off-main job**: one synchronous function run on its own worker thread, its answer awaited on main.
- **Unjudged run**: a run registered before this daemon started, whose pid is not yet proved its own.
- **Ask**: the stored facts a gate's git reads depend on, taken before the reads and compared after them.

Run-local; none goes to `GLOSSARY.md`.

## 5. Locked decisions

- **L1** Each blocking job runs on a worker thread, not as asynchronous git: the synchronous functions stay as they are for the CLI. ADR NNNN-deck-never-blocks, after ADR 0238. Rejected: `execFile` at every site, which rewrites code the CLI shares.
- **L2** A job is named by its file and function, both literals in the caller, never anything from a request. Rejected: one fixed job table, a file S2, S3 and S4 would all edit.
- **L3** Only the daemon opts in to the off-main live check (`judgeOffMain` in `main()`); every other process keeps the synchronous read. A forgotten opt-in is slow, never wrong. Rejected: off-main by default, which makes a CLI read every run as live.
- **L4** Rows over 10 s old decide nothing. A miss answers live, unremembered, and the landing read judges every run asked about meanwhile. Rejected: the ticket's "answer from the last rows", which could remember a wrong "live" for a reused pid (#252).
- **L5** Main judges and the view worker is told: verdicts travel with each view job, beside the roster.
- **L6** The list read gets a 30 s limit, under the 60 s tick, and a tick whose last read is still out is skipped.
- **L7** The lander tick runs once with no list (`unknown`: no kill, no second lander) and, if that pass asked, again with fresh rows. `ensureLander` outside the tick leaves a live, unheard pid to the tick.
- **L8** Landing adoption notes the landings stored running before its read and its sweep touches only those, so a press during the read is never marked interrupted; queued landings start after the sweep. Rejected: reading before the port is bound (the draft), which delays that start by about 2 s.
- **L9** The idle check looks again at the last request and the landings after its read.
- **L10** Gate and report reads run in `runTool` before the store write; `callTool` stays synchronous and takes them as `deps.reads`. It takes the ask again and refuses when it differs. All other checks run at the store write, as today.
- **L11** `callTool` given no reads makes them in place, with the same function. So no check can be skipped, and the test files that post gates through it (about 10) do not change. Rejected: refusing a post with no reads (the draft), which changes them all.
- **L12** A recreated worktree's landing is stored running before the wait, so a second Sign off queues, and it counts for the idle check. After the wait the landing is read again, and land starts only if it is still running with no pid. Other landings stay synchronous up to the spawn.
- **L13** A landing past its limit settles only once its stop has finished, and a close during the stop does not settle it. A stop that returns no promise settles at once, as today.
- **L14** The list of synchronous calls left on main is `isBypassed` and `smartAppControl` (A3). Functions the daemon imports and never calls are named in the test, and proved uncalled by the driven run.

## 6. Assumed decisions

- **A1** Where QA runs. Default: a scratch deck on a copy of the store, on this machine. Trades: a problem that needs the live deck's sessions shows only after release. Rejected: the user's own deck, which a fault would freeze. Level: functionality. Asked: itm_0217fcd654eb.
  Answer: none from the user; the deck took the default, thread open.
  Verdict: stands
- **A2** A run that ended before a deck restart shows as live for about 2 s. Default: so. Trades: closing its tab in those 2 s is refused. Rejected: hold the first page until the list is read, which keeps the freeze. Level: functionality. Asked: itm_64eed2b06f89.
  Answer: none from the user; the deck took the default, thread open.
  Verdict: stands
- **A3** The bar for a call left on main: under 100 ms measured, never on a timer. Default: so. Trades: a slow disk can stretch one of the 2; line 3 then names it. Rejected: move those too. Level: technical.
  Verdict: stands
- **A4** After a restart, a lander whose number another program took is replaced within 60 s, not at once. Default: so. Trades: that landing starts up to a minute later. Rejected: a second read on every press. Level: functionality. Asked: itm_ca61fa2eaee1.
  Answer: none from the user; the deck took the default, thread open.
  Verdict: stands
- red team: a gate judged on a base that has since moved. Held. Git's reads already come before the write today, the first of them about 1.5 s before it, so the only added gap is main's queue. The stored base, verdicts and plan can now change in between: L10's ask covers them (E8), and a landing checks its base again itself.
- red team: a second Sign off while a worktree is recreated. The queue holds only if `running` is stored before the first wait (L12); `startQueued`'s loop relies on the same. The draft missed a user or a sweep settling the landing during the wait: it is now read again before land starts.
- red team: a seventh reader of the list, `Land again`, sat inside the store write. Now in S3.
- red team: `taskkill` closes the child before the stop reports back, so the draft would have written `was killed` in place of `timed out` (L13, E16).
- red team: the draft's fixed job table was one file shared by S2, S3 and S4, which run side by side (L2).
- red team: the bench on a store copy with signed gates could start a real lander; S6 closes them in the copy (E20).

## 7. Out of scope

Store size (itm_96718ce3f08a). Landing-script numbering (itm_7c670d46a26d). File-lock sleeps in `atomic-write.js` and `deck-secret.js`: not child processes; line 3 names them if they hold. A limit on `runWorktrees`' git. Moving `queueView` out of `tickets.mjs` (in the draft): the driven run proves the rest of that file uncalled.

## 8. Slices

Width 2; longest stem 4 (S1, S2, S4, S6).

| Slice | Spec | Files owned | After | Reviewers |
| --- | --- | --- | --- | --- |
| [S1](slices/S1.md) A run's live check never freezes the deck | 1 | `deck/off-main.mjs`, `deck/off-main-worker.mjs`, `deck/liveness.mjs`, `deck/runs.mjs`, `deck/procs.mjs`, `deck/view-pool.mjs`, `deck/view-worker.mjs`, `deck/daemon.mjs`, `deck/README.md` | – | `pilot:typescript-reviewer` |
| [S2](slices/S2.md) The deck's timers and start never freeze it | 1 | `deck/daemon.mjs`, `deck/lander.mjs`, `deck/idle.mjs`, `deck/stalled-waits.mjs`, `deck/landing.mjs` | S1 (`offMain`, `deck/daemon.mjs`) | `pilot:typescript-reviewer` |
| [S3](slices/S3.md) Posting a gate or closing report never freezes the deck | 1, 2 | `deck/gate-reads.mjs`, `deck/server-tools.mjs`, `deck/store-items.mjs`, `deck/closing-report.mjs`, `deck/landing-replies.mjs`, `deck/README.md` | S1 (`offMain`, `deck/README.md`) | `pilot:typescript-reviewer` |
| [S4](slices/S4.md) Recreating a worktree or stopping a child never freezes it | 2 | `deck/landing.mjs`, `deck/recut.mjs`, `deck/pr-writes.mjs`, `deck/run-prune.mjs` | S2 (`deck/landing.mjs`) | `pilot:typescript-reviewer` |
| [S5](slices/S5.md) A freeze names its holder | 3 | `deck/hold-log.mjs`, `deck/slow-read.mjs`, `deck/daemon.mjs`, `deck/server-routes.mjs`, `deck/server-wait.mjs`, `deck/server-tools.mjs`, `deck/off-main.mjs`, `deck/README.md` | S2 (`deck/daemon.mjs`), S3 (`deck/server-tools.mjs`, `deck/README.md`) | `pilot:typescript-reviewer` |
| [S6](slices/S6.md) A new blocking call fails the suite, and the bench proves the bar | 2, 4 | `deck/test/sync-calls.test.mjs`, `deck/test/sync-calls-driven.test.mjs`, `scripts/bench-deck.mjs` | S4 (its calls gone from main), S5 (the holder lines the bench reads) | `pilot:typescript-reviewer` |

Size: S3 stays whole. The draft expected over 400 lines because about 10 test files post gates; L11 leaves those files alone, so S3 is about 330 lines with its own test. New test files are in the slice files.

Added after Gate 1, with no slice file; S6 then also waited for S8 and S13:

| Slice | Spec | Files owned | After |
| --- | --- | --- | --- |
| S7 (added) The archive page test passes at any hour | – | tests only | S1 |
| S8 (added) A gate post holds the deck once | 2 | `deck/server-tools.mjs`, `deck/server-wait.mjs`, `deck/store-items.mjs`, `deck/store-tickets.mjs`, `deck/closing-report.mjs`, `deck/media-attach.mjs` | S3, S4, S5 |
| S9 (added) Three tests hold on a busy machine | – | tests only | – |
| S10 (added) The host bar test cleans up on a busy Windows runner | – | tests only | – |
| S11 (added) Idle memory limit: 96 MB on CI, 104 MB elsewhere | – | tests only | S10 |
| S12 (added) The gate read test holds where git is fast | – | tests only | S3 |
| S13 (added) A Sign off holds the deck once, and the deck starts in parts | 2, 4 | `deck/daemon.mjs`, `deck/lander.mjs`, `deck/landing.mjs`, `deck/chain.mjs`, `deck/closing-report.mjs`, `deck/server-routes.mjs`, `deck/store-*.mjs` | S8 |
| S14 (added) A finished landing holds the deck once, and a failed note stops no landing | 2 | `deck/landing.mjs`, `deck/land-child.mjs`, `deck/closing-report.mjs`, `deck/store-items.mjs` | S13 |
| S15 (added) The first press after a start never holds the deck | 4 | `deck/write-line.mjs`, `deck/daemon.mjs`, `deck/hold-log.mjs`, `deck/server-routes.mjs`, `deck/server-wait.mjs`, `deck/README.md` | S6, S13 |
| S16 (added) A closing report holds the deck once | 2 | `deck/closing-report.mjs`, `deck/gate-reads.mjs`, `deck/gate2-evidence.mjs`, `deck/lander.mjs`, `deck/server-tools.mjs`, `deck/store-items.mjs`, `deck/store-landers.mjs`, `deck/store-runs.mjs`, `deck/store-steps.mjs` | S15 |
| S17 (added) Two quick Sign offs never freeze the deck | 4 | `deck/landing.mjs`, `deck/lander.mjs`, `deck/write-line.mjs`, `deck/README.md` | S14, S15 |
| S18 (added) A burst of changes still costs few refreshes | 4 | `deck/write-line.mjs`, `deck/server-wait.mjs`, `deck/README.md` | S17 |

## 9. Acceptance evidence

In the order a user meets it, on a scratch deck over a store copy:

1. The deck restarts with an old session stored: pages answer at once, and its tab turns to ended about 2 s later (E2).
2. A gate1 and a gate2 are posted while a page is scrolled and a reply sent: neither waits (before 1.7 s and 0.6 s).
3. A Sign off with its worktree deleted recreates it while pages answer; a second Sign off reads `landing queued behind` (E13).
4. Left idle for 6 minutes, past a stalled-wait scan and 6 lander ticks: health max under 700 ms.
5. A planted 300 ms hold leaves one named line in `deck.log`.
6. `bench --press --presses 10`: health max under 700 ms, the slowest press's holder named.
7. A synchronous call added to a route fails the suite, naming the call.

## 10. Status table

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 1 |
| S2 | planned | – | – | – | S1 | 1 |
| S3 | planned | – | – | – | S1 | 1, 2 |
| S4 | planned | – | – | – | S2 | 2 |
| S5 | planned | – | – | – | S2, S3 | 3 |
| S6 | planned | – | – | – | S4, S5, S8, S13 | 2, 4 |
| S7-S18 | added; state in `run.json` | – | – | – | section 8 | 2, 4 |
| feature | planned | feat/deck-never-blocks | – | – | S1-S18 | 1-4 |
