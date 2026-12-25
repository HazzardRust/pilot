# Deck in memory, saves only what changed

Ticket itm_612560564b24. Grilling level: Technical + functionality, **assumed** (itm_e73ada021f58 closed unanswered).

## Overview

- **What changes**: The deck keeps its threads in memory and saves only the thread you changed. The threads move from one big file into a small database beside it.
- **Why**: The deck froze and answered slowly, because it read and wrote every thread again for almost every press.
- **What you'll notice**: A press shows up in under a third of a second. The first start takes about two seconds longer, once.
- **Can it be undone**: Two-way door, by a command: it writes your threads back into the old file, and the old version opens them. It affects every deck on this machine.

## 1. Problem

The deck freezes and answers slowly. Two causes are confirmed (itm_410657925078): most reads parse the whole store
again (one 111 ms parse each on 7 MB), and every change rereads and rewrites all of it (a press saves in 248 ms).
The user asked for "real restructures and re-engineering", not a trim.

## 2. Spec

Lines 1-12 are the ticket's, their bars not loosened; 13-15 were added in planning and agreed with the pilot.

| # | Behaviour | Evidence and bar |
|---|---|---|
| 1 | The deck holds one frozen copy of its threads; every read gets it and none parses the file | test: 0 store parses after start across reads, a lander wait and read-only tool calls (before: 1 per fresh read) |
| 2 | A change saves only the threads and records it changed, in one SQLite transaction, `synchronous=FULL` | test: one reply writes that thread's row, 0 other thread rows, 0 record rows (the counter and the runs row move too); bench: a press saves in under 50 ms at the median (before 248) |
| 3 | The same writes leave the same deck as today's store | test: 28 writes give the deck the base recorded, 0 differences; the existing suites end green |
| 4 | No acknowledged change is lost when the deck is killed in mid-save | test: 12 random kills, 0 acknowledged replies lost. A power cut is **not tested** |
| 5 | A save based on an older copy is refused, never written over | test: two processes, 400 writes to one thread, 0 acknowledged ones lost, each refused one reported to its caller |
| 6 | The first start takes `deck.json` over; `pilot store write-back` writes it back | test and run: both ways on a store copy, 0 differences |
| 7 | Backup, export, restore, recovery of a damaged store (ADR 0157), archive, health, status line and every direct reader work on the new store, live flags and landing pids included | run: each command on a store copy; test: 0 direct readers outside the store's own files (before: 23) |
| 8 | One lookup table per deck version replaces the list scans in the views and the record answer | test: 0 of 43 screens differ; run: home builds in under 2 s CPU at ten times the threads (before 6.7) |
| 9 | The view worker has its threads before it takes a request | run: 0 views answer 503 in a replay at ten times the threads |
| 10 | The whole meets its after bar | bench, load noted, median of 3 rounds: under 2000 ms frozen per 100 s, press to view under 350 ms at the median (before 18147-22875 and 825-991) |
| 11 | The Node floor is 22.13 | `package.json` and the doctor say so; CI job: the suite passes on 22.13.0, 0 SQLite warnings on stderr |
| 12 | No frozen thread reaches code that edits it | test: a gate2 settles through the shared copy, 0 TypeErrors; lander and tool suites green |
| 13 | A save that fails leaves the deck as it was and says so (practitioner: storage engineer) | test: on a full disk or a busy database the old thread reads back, 0 rows change, the caller gets the error |
| 14 | A kill during the first take-over loses nothing (practitioner: storage engineer) | test: killed at each of its 4 steps, the next start has 0 differences |
| 15 | The previous version opens what the write-back wrote (practitioner: release engineer) | run: the base's own `readDeck` on it, 0 differences |

Raw material: a copy of the real store, and the base tree's own reader and bench. Outside confirmation: that old code,
SQLite's `integrity_check`, the CI job on 22.13.

## 3. Findings

Read at `origin/feat/deck-never-blocks` (c8e249c0); anchors checked again at 377e8dda, its landing merge with the base. F1-F16 with their probes: [notes.md](notes.md). What
the design leans on:

- One write seam: `readDeck()` / `writeDeck(deck)` in `deck/store-core.mjs` (791 lines), about 60 write sites that edit in place
  and mostly return the item after saving. `deckSnapshot()` in `deck/store-snapshot.mjs` already hands out a frozen deck.
- 0 of 7233 logged saves over the suite came from an older copy (F2). Only `archiveOld` saves an object that is not the one it read.
- `machine.json` holds live tickets, landing pids, sessions, leases and switches, rewritten beside `deck.json` on each save (F10): two files, so not one transaction.
- The status line reads only `decks` out of `deck.json`, and needs no version (`hooks/context-usage-statusline.js:82`).
- `warmEncoder` (`deck/daemon.mjs`) exists because a write encodes the whole store; it has no job once a write encodes its rows (F13).
- `DeckRefusal` carries a status (`deck/store-core.mjs:75`) and already reaches the page and the tools as its own message; the HTTP answer is
  400 for every one of them, whatever its status (`deck/server-routes.mjs:786`, `deck/refusal-log.mjs:17`).
- **The prototype's hang, likely cause.** `node --test` skips the later `t.after` hooks once one throws. `tempDeck`'s hook removes the
  store directory, which fails with EPERM while the database is open, so `deckOnAPort`'s hook never closes its server and the file
  never ends. Shown: a two-hook test file ends with exit 0, and never ends when the first hook throws (killed at 15 s, exit 124);
  `client-rejoin.test.mjs` on the prototype fails twice with that EPERM at `testUtils.mjs:101` (line 100 at 377e8dda). **Unconfirmed** that this was
  the file that hung: S4 owns confirming it.
- **Unconfirmed**: 1-1.5 s take-over at the daemon's start (F5, from parts; S4); the suite on 22.13 (S8); no writer outside the daemon (F9; S5's check makes one harmless).

Seams, after the deepening pass:

| Seam | Interface | Folded behind it | Category |
|---|---|---|---|
| Deck draft `deck/deck-draft.mjs` (new) | `draftOf(tree)`, `settle(draft)` | copy on write, freezing, sharing unchanged parts, reuse after a save | in-process |
| Store core `deck/store-core.mjs` | `readDeck()`, `writeDeck(deck)`, `deckSnapshot()` (unchanged names) | which store file is behind them | in-process |
| Store rows `deck/store-rows.mjs` (new) | `openRows(dir)`, `loadTree`, `saveTree`, `closeStore(dir)` | schema, row keys, order, revisions, pulling changed rows, stale check, transaction | local-substitutable (a temp directory) |
| Store tree `deck/store-tree.mjs` (new) | `treeAt(dir)`, `saveAt`, `keyOf(dir)` | the one tree a process holds, when it is read again, the checks before a save | local-substitutable |
| Take-over `deck/store-takeover.mjs` (new) | `takeOver(dir)`, `openOrRecover(dir)` | marker, set-asides, build and rename, recovery | local-substitutable |
| Store text `deck/store-text.mjs` (new) | `storeText(dir)`, `textKey(dir)`, `storeBytes(dir)` | 23 direct readers' own file reads | local-substitutable |
| Write-back `deck/store-back.mjs` (new) | `writeBack(dir)`, `backUpStore(dir)` | the old JSON writer, `machine.json`, the hourly backup | local-substitutable |
| Lookup table `deck/item-index.mjs` (new) | `indexOf(items)` | 12 list scans | in-process |
| SQLite door `deck/sqlite.mjs` (new) | `openDatabase(file, options)` | the 22.13 warning, pragmas | local-substitutable |

Deletion test: `warmEncoder` fails it once S4 lands and goes. `keepBackup`'s per-write link goes with S6. `store-text` passes: without it 23 files each learn the database.

## 4. Ubiquitous language

| Term | Meaning |
|---|---|
| Tree | The one frozen deck held in memory, replaced on each save, sharing every unchanged thread |
| Draft | The editable view `readDeck()` gives over the tree; it copies only what is edited |
| Row | One thread, one record or one other top-level field, as the database stores it |
| Marker | The small `deck.json` left after the take-over: version 5, where the threads are, and the deck numbers |
| Take-over | Moving a real `deck.json` into the database, at the daemon's start or the first save |
| Write-back | `pilot store write-back`: the database written out as a version 4 `deck.json` and `machine.json` |

## 5. Locked decisions

Agreed on the ticket or forced by the code; the run's ADR is `docs/adr/NNNN-deck-in-memory.md`.

- **L1** A tree in memory over SQLite rows (ticket). Rejected: an appended log (own compaction and torn-line repair); rows with no tree (164 whole-deck reads gain nothing).
- **L2** `synchronous=FULL`, WAL (ticket; measured 4.4 ms against 4.1 for NORMAL).
- **L3** `readDeck()` and `writeDeck()` keep their names and meaning, so the 60 write sites stay as they are. `writeDeck` takes only a draft `readDeck` gave; `archiveOld`, the one exception, is changed. Rejected: a clone per write (7 MB each).
- **L4** Table `part(list, id, pos, rev, body, machine)`: `body` is the portable stored form (ADR 0230), `machine` the row's machine-bound part, so one transaction holds both and an export leaves `machine` out. A deleted row keeps its key with both null, so another connection sees it go. `machine.json` keeps only the root overrides between backups.
- **L5** A `deck.json` that holds a real deck always wins over the database, which is first set aside as `deck.db.replaced-<day>`. So import, restore, a hand-placed file and the previous version all come back in by the same take-over. A read never takes over; the daemon's start and the first save do.
- **L6** Take-over order: keep the old bytes as `deck.v4-<day>.json`; build `deck.db.new`; rename it to `deck.db`; replace `deck.json` with the marker. A kill before the last step leaves the real `deck.json`, and the next start repeats.
- **L7** The marker carries `decks`, so the status line reads a small file, unchanged, and opens no database.
- **L8** The view worker opens its own read-only connection and pulls rows newer than its revision. Rejected: main posting changed threads (main pays the copy).
- **L9** A refused save is a `DeckRefusal` with status 409, so the page and the tools show it by the path they have.

## 6. Assumed decisions

- **A1** The backup is up to one hour old: written off the main thread at start, then hourly when something changed.
  Level: functionality. Trade: a damaged database loses up to an hour, not one change. Rejected: a backup per save, which is the cost being removed. Question itm_952a9a7a3ca7: answered "Up to 1 hour".
  Verdict: stands — pressed by the user on itm_952a9a7a3ca7
- **A2** A refused save shows "Not saved: the deck changed at the same moment. Try again."
  Level: functionality. Trade: the user may press again. Rejected: retrying alone, which needs 60 write sites safe to run twice. Question itm_6a7d78ca317a: answered "Show an error".
  Verdict: stands — pressed by the user on itm_6a7d78ca317a
- **A3** QA runs on a scratch deck (`pilot deck --scratch`) on a copy of the real store, never port 4321.
  Level: functionality. Trade: the real take-over first happens at the user's update. Rejected: switching the real deck before Sign off. Question itm_1d5bde252474: answered "Test deck on a copy".
  Verdict: stands — pressed by the user on itm_1d5bde252474
- **A4** Going back takes `pilot store write-back`; without it the old version refuses to open and changes nothing.
  Level: functionality. Trade: a command, run while the new version is installed. Rejected: leaving the old file, which opens as an outdated deck. Question itm_a2fe9c58bd9a: answered "One command".
  Verdict: stands — pressed by the user on itm_a2fe9c58bd9a
- **A5** The draft is our own module, about 60 lines.
  Level: technical. Trade: ours to maintain. Rejected: Immer, a dependency; its docs did not settle whether a saved draft stays usable. Question itm_6cf399b4193a: answered "Our own module".
  Verdict: stands — pressed by the user on itm_6cf399b4193a

## 7. Out of scope

- Rebuilding only the cards that changed, and sending Rune only the changes (later proposals on itm_f95bc202adc1).
- A freeze bar at ten times the threads: the prototype still froze 17960 ms per 100 s there. Lines 8 and 9 are the only 10x bars.
- Month archives and the JSONL logs stay files. A power cut stays untested. `docs/design/*/recount.mjs` scripts read a file they are given.

## 8. Slices

**The build starts after deck-never-blocks lands** on `hazzardrust-pilot` and that base is merged into `feat/deck-in-memory`; no slice is cut before.

Width 5; longest stem 4 (S2 → S4 → S6 → S9). 9 slices, inside the 6-9 agreed; S10-S16 were added after Gate 1.

| Slice | Title | Spec | Files owned | After | Reviewers | File |
|---|---|---|---|---|---|---|
| S1 | One command prints how long the deck freezes | 10 | `scripts/bench-deck.mjs`, `scripts/bench-replay.mjs` (new), test | – | typescript | [S1](slices/S1.md) |
| S2 | The deck reads its threads from one shared copy | 1, 12 | `deck/deck-draft.mjs` (new), `deck/store-core.mjs`, `deck/store-snapshot.mjs`, `deck/store-archive.mjs`, tests | – | typescript | [S2](slices/S2.md) |
| S3 | Every command reads the store through one door | 7 | `deck/store-text.mjs` (new), `deck/testUtils.mjs`, the readers and tests its file lists | – | typescript | [S3](slices/S3.md) |
| S4 | A reply saves one thread, into the database | 2, 3, 6, 14 | `deck/store-rows.mjs`, `deck/store-takeover.mjs` (new), `deck/store-core.mjs`, `deck/store-snapshot.mjs`, `deck/store-text.mjs`, `deck/daemon.mjs`, `deck/testUtils.mjs`, `scripts/gate.mjs`, tests | S2 (`deck-draft.mjs`), S3 (`store-text.mjs`), S8 (`sqlite.mjs`) | typescript, database | [S4](slices/S4.md) |
| S5 | A save that cannot be kept says so and loses nothing | 4, 5, 13 | `deck/store-rows.mjs`, tests | S4 (`store-rows.mjs`) | typescript, database | [S5](slices/S5.md) |
| S6 | The way back, the backup and the recovery | 6, 7, 15 | `deck/store-back.mjs` (new), `deck/store-takeover.mjs`, `deck/store-recovery.mjs`, `deck/store-restore.mjs`, `deck/daemon.mjs`, `bin/pilot.mjs`, tests | S4 (`store-takeover.mjs`) | typescript | [S6](slices/S6.md) |
| S7 | Screens look threads up instead of scanning | 8 | `deck/item-index.mjs` (new), `deck/items.mjs`, `deck/owed.mjs`, `deck/view/thread.mjs`, `deck/view/tickets.mjs`, tests | – | typescript | [S7](slices/S7.md) |
| S8 | The deck runs on Node 22.13 and says so | 11 | `package.json`, `package-lock.json`, `deck/sqlite.mjs` (new), `.github/workflows/gate.yml`, tests | – | typescript | [S8](slices/S8.md) |
| S9 | Screens never answer "unavailable" while loading, and the whole meets its bar | 9, 10 | `deck/view-pool.mjs`, `deck/view-worker.mjs`, `deck/daemon.mjs`, tests | S1 (`--replay`), S5 (`store-rows.mjs`), S6 (`daemon.mjs`), S7 (`indexOf`) | typescript | [S9](slices/S9.md) |
| S10 | No save is lost while the store is being replaced | new: an acknowledged save is served after another process writes back, restores or replaces the store | `deck/store-rows.mjs`, `deck/store-tree.mjs`, `deck/store-takeover.mjs`, `deck/store-back.mjs`, `deck/store-restore.mjs`, `deck/store-move.mjs`, tests | S6 (`store-back.mjs`) | database | [S10](slices/S10.md) |
| S11 | The run record answers without searching every thread again | 8, 10 | `deck/item-index.mjs`, `deck/store-runs.mjs`, `deck/store-tickets.mjs`, test | S10 | typescript | [S11](slices/S11.md) |
| S12 | The failing-save tests fail a save on Node 22.13 too | 11, 13 | `deck/testUtils.mjs` | S10 | typescript | – |
| S13 | The backup process no longer upsets two tests | 7 | two tests | S9 | typescript | – |
| S14 | An import over a lone database asks first | 7 | `deck/store-move.mjs`, `deck/store-rows.mjs`, `deck/store-takeover.mjs`, `deck/store-text.mjs`, `deck/store-tree.mjs`, `deck/store-file.mjs`, `deck/write-line.mjs`, `deck/daemon.mjs`, tests | S13 | typescript | – |
| S15 | Every refused press says so instead of being sent again | A2 | `deck/ui/js/inplace.mjs`, `deck/ui/js/reply.mjs`, `deck/ui/js/move.mjs`, `deck/ui/deck.css`, tests | S13 | typescript | – |
| S16 | A save that finds the database busy is refused in plain words | 13 | `deck/store-rows.mjs`, `deck/stale-save.mjs`, test | S14 (`store-rows.mjs`) | typescript | – |

Walking skeleton: S2, a real deck served from one shared copy with every write site going through a draft.

**The existing suites, settled early.** S2 and S4 each end only when the whole suite finishes and every failure is one the base has
too, on the same machine and load. S4 first runs `client-rejoin.test.mjs` and one `deckOnAPort` file, to confirm or drop the hang's
cause in §3. If S4 cannot get there, it stops and reports, and no later store slice starts.

- red team: draft and rows in one slice gave a failing suite two suspects. S2 now proves the draft on the whole suite while the file is still JSON; until S4 lands, reads are fast and saves are not.
- red team: S3 and S4 would each half-build the file readers. S3 now moves every reader to `storeText` while the file is still JSON; S4 changes only what is behind it.
- red team: S5, S6 and S9 all wanted `store-takeover.mjs` or `daemon.mjs`. Recovery sits behind `openOrRecover`, which S6 owns; S9 comes after S6.
- red team: after S4, `pilot store restore` would bring a deck back with no live tickets, since `machine.json` no longer holds them. S6's restore writes back first, then swaps as today.
- red team: a draft cannot be posted to a worker thread (`DataCloneError`). S2 checks every `offMain` argument (`gate-reads.mjs:127`, `daemon.mjs:323`).
- red team: the gate's home-store guard watches only `deck.json`, and a WAL save does not touch `deck.db` either. S4 adds `deck.db-wal`.
- red team: the bench counts parses by opens of `deck.json`, so it would read 0 falsely. S1 prints `parses n/a` when it finds the marker.

Overlaps, none landed: feat/self-right edits `deck/items.mjs`, `deck/archive.mjs`, `deck/daemon.mjs`, `bin/pilot.mjs`, `scripts/gate.mjs` (S3, S4, S6,
S7, S9); feat/deck-never-blocks edits `deck/daemon.mjs`, `deck/view-pool.mjs`, `scripts/bench-deck.mjs`, `deck/testUtils.mjs` and lands first.

## 9. Acceptance evidence

On a scratch deck on a copy of the real store, in the order the user meets it:

1. Start it: the threads, live ticket and queue order are the ones the old deck shows; the old file is kept beside the marker.
2. Press a reply in the browser and in Rune: it shows in under 350 ms at the median, and no screen answers "unavailable".
3. `node scripts/bench-deck.mjs --replay` on the base and on this branch, one after the other: both lines read side by side.
4. Kill the deck in the middle of a press, start it again: every reply that showed as sent is there.
5. `pilot store export`, `pilot store restore`, the Archive page, `pilot stoppers` and the status line each answer as before.
6. `pilot store write-back`, then the base version started on the same directory: the same threads, the last reply included.

## 10. Status table

| Slice | State | Branch | PR | Worktree | After | Spec |
|---|---|---|---|---|---|---|
| S1 | planned | | | | – | 10 |
| S2 | planned | | | | – | 1, 12 |
| S3 | planned | | | | – | 7 |
| S4 | planned | | | | S2, S3, S8 | 2, 3, 6, 14 |
| S5 | planned | | | | S4 | 4, 5, 13 |
| S6 | planned | | | | S4 | 6, 7, 15 |
| S7 | planned | | | | – | 8 |
| S8 | planned | | | | – | 11 |
| S9 | planned | | | | S1, S5, S6, S7 | 9, 10 |
| Deck in memory | planning | | | | | 1-15 |
