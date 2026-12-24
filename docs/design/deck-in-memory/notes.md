# Design notes: deck in memory (ticket itm_612560564b24)

Handoff notes, not the artefact. `architecture.md` is not written yet. Grilling level: Technical + functionality,
**assumed** by default (itm_e73ada021f58 closed after 20 minutes unanswered), not the user's choice.

"Read" = read in code at cf8ba780 or at origin/feat/deck-never-blocks (DNB), which lands first. "Ran" = probed.

## Findings

| # | Finding | How known |
|---|---|---|
| F1 | One read seam and one write seam: `readDeck()` and `writeDeck(deck)` in `deck/store-core.mjs`; about 60 write sites read, edit in place, then write. `deckSnapshot()` in `deck/store-snapshot.mjs` already hands out one frozen deck, keyed on the stat of `deck.json` and `machine.json`. | read |
| F2 | In-process saves from an older copy: 0 of 7233 logged saves over the deck suite on DNB (6366 with a known base, 867 with none). 829 of the 867 are the version upgrade inside `readDeck`; the other 38 are `archiveOld`, which writes `{ ...deck, items }`. So refusing a stale save breaks no flow the suite covers. | ran, logging patch |
| F3 | The store today, 7,438,456 bytes: 730 items 2.56 MB, 304 records 3.47 MB, 17 runs 15 KB, everything else under 3 KB. | ran on a copy |
| F4 | CPU ms, Node 26: parse whole 63, `fromStored` whole 124, read every row 110, parse rows joined 62. So load by one joined parse and one `fromStored`, about 0.3 s; the analysis prototype decoded row by row and took 0.9 s. | ran |
| F5 | Save of the largest thread (246 KB) + runs + seq, synchronous=FULL: median 8.8 ms (Node 26), 5.1 ms (22.13). Take-over: encoding cold 1.0-1.3 s, inserts 0.25 s. | ran |
| F6 | Node 22.13.0 has `DatabaseSync`, WAL, `readOnly` and `VACUUM INTO`, but **not** `sqlite.backup()`. It prints an `ExperimentalWarning` on stderr; 26.12 did not. | ran, official 22.13.0 zip, checksum OK |
| F7 | On Windows a store directory cannot be removed while the database is open (EBUSY / EPERM). Tests and scratch decks need a close. | ran |
| F8 | `PRAGMA data_version` moves only on another connection's commit; about 0.02 ms. A stat is about 0.04 ms. | ran |
| F9 | No writer outside the daemon was found: `scripts/lander.mjs`, `timings`, `audit-spend`, `lesson-report` import store modules and the ones seen only read; `holdLanding` runs in the daemon. Not swept exhaustively. | read, partly |
| F10 | `machine.json` holds live tickets, landing pids, run sessions, leases, switches and root overrides, rewritten on every save. One transaction (line 2) means all but the roots must move into the database. | read |
| F11 | The status line parses the whole `deck.json` on each render, only to read `decks`. itm_8514c4dbaa75 may remove that number. | read |
| F12 | 120 test files mention `deck.json`, `machine.json` or `storeFile()`, 374 lines. `deck/testUtils.mjs` (`takeLive`, `storedDeck`, `postStored`) reads and writes the file directly. This is likely the largest cost of the run. | counted |
| F13 | DNB adds `warmEncoder` / `holdWrites`, because a write encodes the whole deck. Once a write encodes only its rows, that warm-up has no job. | read |
| F14 | `package.json` says Node >=22.8.0; CI runs 26 only (`claude.yml` 22), so nothing runs the suite on the floor. | read |
| F15 | `scripts/bench-deck.mjs --press` gives press-to-refreshed, reply and health times, but not "frozen ms per 100 s" (line 10); the analysis used its own removed `drive.mjs`. Its parse count hooks opens of `deck.json`, so it reads 0 falsely on the new store. | read |
| F16 | Immer finishes a draft by revoking it; about 60 write sites return the item after saving, so its draft would throw there. From memory of its docs, **unconfirmed**. | not checked |

Direct readers of the file to move (line 7): `deck/archive.mjs` `liveDeck`, `deck/archive-cache.mjs` (signature by file
stat), `deck/archive-kinds/{backups,friction,handoffs,reports,runs,threads,tickets}.mjs`, `deck/stoppers.mjs`,
`deck/store-bundle.mjs`, `deck/store-move.mjs`, `deck/store-restore.mjs`, `deck/store-recovery.mjs`, `deck/scratch.mjs`,
`deck/health.mjs`, `deck/store-core.mjs`, `deck/store-snapshot.mjs`, `hooks/context-usage-statusline.js`,
`scripts/{gate,bench-deck,measure-wording,media-bench}.mjs`. That is 23 by my grep, against the ticket's 19.

## Design leaning (none of it agreed)

1. **Draft over a frozen tree.** `readDeck()` returns a copy-on-write proxy over the shared tree, so the write sites
   stay as they are; readers get `deckSnapshot()`. After a save the draft must stay usable: some functions write twice
   and most return the item. Rejected: cloning per write (7 MB each), rewriting every write site.
2. **Rows.** `deck.db`, WAL, synchronous=FULL: one row per thread, one per record, one per other top-level field, each
   with position, revision, body, and its machine-bound part apart so an export can leave it out. Deletes leave a
   tombstone so another connection sees them. Records have no id: a row key follows the object a copy came from.
3. **A `deck.json` that holds a deck always wins.** After take-over `deck.json` becomes a small marker, `version: 5`,
   which today's code refuses ("is version 5, and this deck reads version 4") instead of opening an empty deck. A real
   deck put there by hand, by `pilot store import` or by the previous version is taken over again, and what the
   database held is set aside first. So the way back is writing `deck.json` with today's writer.
4. **Take-over happens at the daemon's start or at the first save, never on a read**, so a newer CLI does not pull the
   file from under an older running deck. One `BEGIN IMMEDIATE`, then the marker; a crash between repeats it.
5. **Stale save.** Inside the transaction the stored revision must equal the draft's, else roll back and throw. The
   daemon checks `data_version` before each read, so it is current unless another process saves in between.
6. **Backup.** Today `.bak` is one write old. Leaning: `deck.json.bak` written off main at start and hourly when
   changed, so `restore` and corruption recovery keep their format. Cost: a corrupt database loses up to an hour, not
   one write. This is the user's to decide.
7. **View worker** starts with the daemon, loads before it says ready, then pulls rows newer than its revision.
8. **View index**: one `WeakMap` keyed on the frozen items array, in a new file (`deck/items.mjs` is at 799 lines).

## Gaps in the ticket's lines

- 2: a reply also changes `seq` and the runs row; the pin should be "one thread's row, no other thread's, no record's".
- 4: covers a killed process; a power cut is untested and the line should say so.
- 6, 7: the corrupt-store recovery (ADR 0157) is not named and its promise changes (leaning 6).
- 10: needs a bench mode that prints frozen ms per 100 s, or it cannot be repeated.
- 11: needs a CI job on 22.13, and the warning in F6 handled.
- 12: has no evidence of its own beyond a frozen reader throwing. The bar is still to write.

## Questions to post (spec first)

1. Backup cadence (leaning 6). 2. What a refused save shows the user. 3. QA environment: a scratch deck on a copy of
the store, never port 4321. Technical, may stand assumed: own draft module, marker version 5, roots stay in `machine.json`.

## Slice sketch (not red-teamed)

Bench mode; draft + rows + take-over behind `readDeck`/`writeDeck` (skeleton; must carry the testUtils change, may need
splitting); stale refusal and kill test; way back, backup, restore, recovery; other direct readers; view worker; view
index; Node floor and CI. The ticket agreed 6-9 slices; F12 may push it over.

## State of the run

- Merge thread itm_ae37817c07de is open, recommending "Merge none". Nothing merged, nothing resolved. A background
  `pilot wait --as architect --item itm_ae37817c07de` belongs to the first architect session.
- Not done: findings to `main`, the questions, `architecture.md`, slice files, `brief.md`, the ADR, the glossary.
- Not read: `deck/doctor.mjs`'s Node check, the ADR 0230, 0236, 0238 and 0243 texts, self-right's diff beyond its file list.
- Prototype suite: **no result for the whole suite.** The first run hit a 580 s limit; the second stopped moving after 74 s,
  781 tests ok and 51 not, and was ended after 17 minutes. The last output was around the `client.mjs` tests, cause not
  looked into. Of the 51, at least 41 are `undefined (reading 'push'/'find')`, which fits a test reading the file straight
  from disk (F12) but was not traced one by one; EPERM on removing a temp directory shows up too (F7). No refused
  stale save among them. So "existing suites green" is neither shown nor ruled out, and a hang is a live risk.
- The baseline on DNB, unpatched but for the logging, had 40 distinct failing tests on this loaded machine, cause not
  looked into; some may be the machine, some DNB's own.
- Throwaway worktree `C:/Users/jrylk/Projects/pilot-probe-deck-in-memory` (detached at DNB, holds an uncommitted rough
  prototype: `deck/deck-draft.mjs`, `deck/store-core.mjs`). Remove with `pilot worktrees remove` when done.

## Corrections (second architect, 2026-12-24)

- Line 12 has evidence of its own on the ticket: "a test drives a gate2 settle through the shared copy without a TypeError".
- The hang: a throwing `t.after` skips the later ones, so a store directory that cannot be removed leaves a test server open. Probe: a file
  with two `t.after` hooks ends with exit 0, and is killed at 15 s (exit 124) when the first throws. On the prototype
  `client-rejoin.test.mjs` fails twice with EPERM at `deck/testUtils.mjs:101` but does end, so which file hung is still not shown.
- F16: Immer's async and pitfalls pages do not say whether a finished draft stays usable. Still unconfirmed.
- F11: the status line reads only `decks`, so the marker carries `decks` and the hook stays as it is (L7).
- The prototype worktree still stands: `pilot worktrees remove` keeps it as dirty, and `main` was asked. An earlier draft is the first code block of the ticket body in `~/.claude/pilot/audits/deck-slow-2026-12-23/`.
