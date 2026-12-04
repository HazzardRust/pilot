# stoppers-recount: `pilot stoppers` recounts the stopper ledger over deck.json and its archives

## Overview

- **What changes**: A new read-only command, `pilot stoppers --from <iso> --to <iso>`, prints the stopper ledger's nine kinds (C1-C9): for each, its count, minutes, minutes with overlaps on one ticket merged, and the count in the last 24 h. It reads deck.json, every month archive and the logs. `--blocking` adds the after-bar replay of blocking questions.
- **Why**: The ledger was counted with pasted one-liners. They had no window start (75 of 137 C1 events fell before the window), and since the deck archived resolved items on 2026-12-03 they read deck.json alone: C2 now finds 37 of 201 events, and C6 finds 0 of its 33 minutes.
- **What you'll notice**: One command reproduces the ledger. On today's store, window 2026-11-21T11:59Z..2026-12-03T12:00Z gives C1 62, and `--blocking` gives Blocked 64/41/10891/34/13/3903 and decision 24/21/8608/17/13/7452.
- **Can it be undone**: Two-way door. It writes nothing, and a revert removes the command.

## 1. Problem

The user wants to see what stops unattended runs and for how long, recounted correctly and repeatably. The ledger's C1 command has no window-start filter (case logbook itm_a1c623ca3c88:350). Since 2026-12-03 the deck moves resolved items to `deck.archive-YYYY-MM.json`, so any count over deck.json alone undercounts. The ledger's one-off commands live in prose (`docs/design/autonomy-analysis/stoppers.md`, #199), and the after-bar script `lat.mjs` that blocking-bar's §9 item 5 depends on is gone.

## 2. Spec

W1 is the window `--from 2026-11-21T11:59:00Z --to 2026-12-03T12:00:00Z`. "The QA copy" is a temp copy of the live store dir, made at QA time (L6). Every W1 number below was reproduced on 2026-12-04 by a probe over such a copy.

| # | Behaviour | Evidence | Bar |
| --- | --- | --- | --- |
| 1 | `pilot stoppers --from <iso> --to <iso>` prints one line per stopper kind C1-C9: count, minutes, union, last-24h count. It reads deck.json and every `deck.archive-*.json`, one item per id, the live copy first. | test seeds three answered blocking questions: `itm_a` only in `deck.archive-2026-11.json`, `itm_b` only in deck.json, `itm_c` in both; plus `itm_d` only in `deck.json.bak`, `deck.v3-2026-11-30.json` and `deck.json.replaced-2026-11-21` | C1 count 3 (a, b, c once; d never), not 2, 4 or 5. On the QA copy, W1: C2 201 9695 · 33; C3 39 5811 · 8; C6 8 33 · 1 (deck.json alone: C2 37, C6 0 min) |
| 2 | `--from` filters every kind on the same event time `--to` does (L3). | QA copy, W1 | C1 62, 19499 min, last-24h 8. Without the window start (`--from 1970-01-01T00:00:00Z`): 137, 22004 |
| 3 | `--blocking` prints a `Blocked` and a `decision` line: posted, answered, waited, dueUnflagged, matchRec, savedMin (L4). | QA copy, W1 | Blocked: 64 posted, 41 answered, 10891 waited, 34 due, 13 matching, 3903 saved; decision: 24, 21, 8608, 17, 13, 7452 |
| 4 | Nothing is written to the store dir it reads. | test spawns `bin/pilot.mjs stoppers` on a seeded `PILOT_DECK_DIR`, with and without `--blocking` | zero files changed: sha256, mtime and the file list identical before and after |
| 5 | *(implied)* It prints numbers and its own labels only, never an item's title, body, reply or a log line. *practitioner: the ledger's own L5, counts and ids only* | test seeds a marker string in a title, a body, a reply and a log line | zero occurrences in stdout and stderr |
| 6 | *(implied)* A missing or non-ISO `--from`/`--to`, or `--from` not before `--to`, exits 2 with the usage. | test | exit 2, usage on stderr, stdout empty |
| 7 | *(implied)* A log kind also reads its rotation (`wrapper.log.old`, `handoff-trace.jsonl.old`), as the archive page's trace and text-log kinds do. *practitioner: an SRE recount reads the rotated log, not only the live one* | test seeds an event only in `.old` | counted once |
| 8 | *(implied)* A source that is missing prints `missing <file>` on its kinds' lines, not zeros. A line that cannot be parsed is skipped and counted on a closing `skipped <n> unreadable lines` line. A month archive the deck cannot read is named on stderr, as `archivedItems` does. | test: no `classifier.log`, one torn line in `wrapper.log` | C4 and C8 read `missing classifier.log`; `skipped 1` |

## 3. Findings

- `deck/archive.mjs:72-98`: the archive page's read-only seam. `liveDeck(dir)` reads deck.json through `readDeckFile` (`deck/store-recovery.mjs:80`, a pure read, null on unreadable) and never calls `readDeck`, which upgrades and recovers the store (both writes). The private `settledOnce` (:78) dedupes by id with the live copy first, but drops open items.
- `deck/store-archive.mjs:183` `archivedItems(dir)`: every month file's items, newest first. A month it cannot read is named on stderr and passed over (:196-202).
- `deck/store-defaults.mjs:22` `defaultable(item)` and `DEFAULT_MS` (20 min): the live rule. At the base, 6a022d8a, it has no author clause. The replay calls it on an unflagged copy, so a later clause on the blocking path (the fix round's `pilot:pilot` limit on the Blocked: exemption) cannot move spec 3's numbers. Probe: all 62 W1 items are `defaultable` once unflagged; `>=` and `>` 20 min give the same 34 and 17; no reply text differs from `recommended` only by whitespace.
- `deck/speed-summary.mjs` + `bin/pilot.mjs:68,231,668`: the most similar command. It is a read-only summary of a store file, `main(argv, { dir, out, err })` returns an exit code, `storeDir()` honours `PILOT_DECK_DIR` (`deck/store-dir.mjs:19`), and `deck/test/speed-summary.test.mjs` spawns `bin/pilot.mjs` in a temp dir.
- `docs/design/autonomy-analysis/stoppers.md` (#199, unlanded): the nine kinds' definitions and commands. Its source files are all in the store dir: `classifier.log`, `tests/ledger.jsonl`, `handoff-trace.jsonl`, `wrapper.log`, and deck.json `records[].record.friction`.
- `deck/archive-kinds/trace.mjs:11`, `textlogs.mjs:13`: hand-off trace and wrapper.log are read with their `.old` rotation.
- Probe (2026-12-04, scratch copy, removed): the union of live and archive is 1920 items. All W1 numbers in §2 match the ledger and the 2026-12-03 analyst run. C4 608/547/90, C5 24/226/15, C7 35/21/15, C8 49/1/10 and C9 1 also reproduce today with no window start.
- `docs/design/blocking-bar/architecture.md` §9 item 5 names `pilot stoppers --blocking` as its post-landing measure.
- `GLOSSARY.md:153` **Ledger row** already means a test-ledger row, so this run says *stopper kind*, never "ledger row".

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Store union (`deck/archive.mjs`) | `storeItems(dir) → Item[]` | `settledOnce`'s id de-dup and live-first rule; `archiveRows` keeps it as `storeItems(dir).filter(settled)` | in-process (pure read of local files) |
| Stopper kinds (`deck/stopper-kinds.mjs`) | `KINDS: Kind[]`, `ledgerRows(sources, window) → Row[]` | each kind's event extraction, window filter, sum, per-key union, last-24h | in-process (pure) |
| Blocking replay (`deck/stoppers-blocking.mjs`) | `blockingReplay(items, window) → { Blocked, decision }` | the lat.mjs definitions over `defaultable` and `DEFAULT_MS` | in-process (pure) |
| Command (`deck/stoppers.mjs`) | `main(argv, { dir, out, err }) → exit code` | argv and window parse, source reads, printing | local-substitutable (temp store dir) |

Deletion test: delete `storeItems` and the de-dup rule is written twice (archive, stoppers), which drift, so it earns its keep. That is fold slice S1, about 15 changed lines. Delete `ledgerRows` and each kind repeats window, sum and union, so it earns its keep. `blockingReplay` is its own module because it is the one piece with a different output shape, and S3 and S4 can then run side by side.

## 4. Ubiquitous language

- **Stopper kind**: one row of the stopper ledger, C1-C9, with its source, event time and minutes rule.
- **Event time**: the one timestamp of a kind's event that both `--from` and `--to` filter (L3).
- **Store union**: deck.json's items plus every month archive's, one per id, live copy first.
- **Union minutes**: a kind's spans merged per ticket, so overlapping waits count once.
- **Blocking replay**: answered blocking questions re-read as if posted plain under today's `defaultable`.

*Stopper kind* goes to `GLOSSARY.md` in S2. The rest are run-local.

## 5. Locked decisions

Grilling depth: **forks** (itm_51cf2b914bfd, answered by the user). Only decisions that fork the deliverable go to the user.

- **L1** The command lives in `deck/stoppers.mjs` beside `speed-summary.mjs`, wired like `pilot speed`. Rejected: a script under `scripts/` (not on `pilot`'s surface).
- **L2** Reads go through `storeItems` (`liveDeck` + `archivedItems`) and plain `fs.readFileSync` of the logs, never `readDeck`, `listItems` or a store writer. Only `deck.json` and files matching `MONTH_FILE` (`store-archive.mjs:34`) are read. `deck.json.bak`, `deck.v3-*.json` and `deck.json.replaced-*` are never read, because they would double count. Rejected: `readDeck` (upgrades and recovers, so it writes).
- **L3** Each kind has one event time, and `--from <= at <= --to` filters it; last-24h is `at > to - 24 h`. The event times are: C1 the user's first reply; C2 `resolvedAt`; C3 `idleNoted ?? crewWaitNoted`; C4 and C8 `when`; C5 `at`; C6 the trace row's `at`; C7 the line's stamp; C9 the record's `updatedAt`. Minutes are the ledger's own rule per kind. A span is not clipped to the window. Rejected: filtering C1 on `postedAt` (it gives the same 62 on W1, but splits `from` and `to` over two fields).
- **L4** Replay definitions, recovered from the analyst's numbers: posted = blocking question with `postedAt` in the window; answered = first `from: 'user'` reply `<= to`; waited = Σ(reply − postedAt); dueUnflagged = answered with `defaultable({ ...item, blocking: false, replies: [], resolvedAt, resolution unset })` and wait `>= DEFAULT_MS`; matchRec = dueUnflagged with reply text `=== recommended`; savedMin = Σ(wait − DEFAULT_MS) over matchRec. `Blocked` is a title starting `Blocked:` (`isBlockedTitle`); `decision` is every other blocking question. Rejected: a copy of the predicate (it drifts from the deck's rule).
- **L5** Output is numbers and fixed labels only (spec 5), as plain space-separated lines, one per kind (`C1 62 19499 15028 8 <label>`) under a header line, as `pilot speed` prints. No `--json`. Rejected: a Markdown table in the ledger's columns (share and cum % belong to a ranking, which is the ledger's prose; plain lines grep and diff).
- **L6** Spec 2 and 3 evidence runs on a temp copy of the live store, made by QA (`T=$(mktemp -d)`, copy the deck files, the logs and `tests/ledger.jsonl`, run `PILOT_DECK_DIR=$T pilot stoppers …`, `rm -rf "$T"`). Nothing is committed, since the copy holds the user's item bodies. Tests seed synthetic stores. Rejected: a frozen 2026-12-03 copy (not needed: today's store reproduces every number, and it would be the user's data kept on disk).
- **L7** One fold (S1): `storeItems` replaces `settledOnce`'s union, and archive behaviour stays byte-identical, with the existing archive tests as the evidence.
- **L8** Nothing a Gate 1 sign-off needs lives only in a slice file.
- **L9** Base: `feat/blocking-bar` (6a022d8a), per the pilot's ruling. Its gate2 is signed and queued to land, and `hazzardrust-pilot` does not yet hold it. S3 stands on blocking-bar's `defaultable` (`deck/store-defaults.mjs:22`), which `hazzardrust-pilot` lacks. Once blocking-bar lands, the new tip comes in by a plain `git merge`, never a rebase.
- The run's ADR is `docs/adr/0253-stoppers-recount.md` (ADR 0253), written in S2: the stopper ledger is recounted by a read-only command over the store union.

## 6. Assumed decisions

- **A1** (spec 1, itm_08075823194c) Which kinds: **all nine, C1-C9**. Trade: 5 slices against the ticket's estimate of 2. Rejected: deck kinds only (C1-C3, C9), which leaves C4-C8 hand-run, and C6's minutes read 0 off deck.json alone.
  Answered: All nine (C1-C9) (itm_08075823194c), the default.
  Verdict: stands — the user chose All nine on itm_08075823194c, and queued itm_e70537879f73 needs C6/C7 counted
- **A2** (spec 1, itm_01d07c53be4d, closed Assumed by the pilot) Minutes: **summed `minutes` plus a `union` column** (per ticket; `-` for the gap kinds C4, C7, C8, for C5 and for C9). Trade: one more column. Rejected: summed only (hides the double count: C2 W1 9695 vs 3304); union only (breaks comparison with the ledger and with spec 3's sums).
  Verdict: stands — summed stays comparable with the ledger and spec 3; the union column is additive and no queued ticket reads the output shape
- red team: walked S2's first behaviour against `deck/archive.mjs:72`. `liveDeck` returns `{ items: [] }` for an unreadable deck.json, which would print zeros. S2 therefore checks `readDeckFile` first and prints `missing deck.json` (spec 8).
- red team: `archivedItems` passes over an unreadable month with a stderr line only (`store-archive.mjs:200`), a silent undercount for a recount. That is accepted, because the line names the file. Spec 8 keeps it visible, and a test asserts the stderr line.
- red team: C6 on deck.json alone gives 8 events but 0 min today (all 8 hand-off items are archived), against 33 over the union. S5 takes items from `sources.items` (the store union), never deck.json, and its bar is 33.
- red team: S3 and S4 both touch the command's output. Printing is generic over `ledgerRows`' rows, and S3 adds only its flag and its own printer to `deck/stoppers.mjs`. S4 changes only `deck/stopper-kinds.mjs`, so S3 and S4 own disjoint files. S5 adds kinds to `KINDS` in `stopper-kinds.mjs` too, so it comes after S4.
- red team: S2 is near the 250-line limit (command, C1, union, CLI wiring, glossary, ADR, tests). The union column is in S2 because C1 already has overlaps; if S2 runs past the limit, the implementer stops and asks.

## 7. Out of scope

- Fixing stoppers.md's C1 command text (#199, feat/autonomy-analysis), and the "Counted and rejected" kinds X1-X3.
- Any write: no ledger file, no cache, no change to the archive pass or `DEFAULT_MS`.
- Hand-off trace reasons (itm_e70537879f73): a later run may add a reason column to C6.
- `--json`, plots, per-ticket breakdowns.

## 8. Slices

Width 2; longest stem 4

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | The archive and the recount share one store union | 1 | `deck/archive.mjs`, `deck/test/store-items.test.mjs` (new) | – | `pilot:typescript-reviewer` | [S1](slices/S1.md) |
| S2 | `pilot stoppers` prints C1 in a window | 1, 2, 4, 5, 6, 8 | `deck/stoppers.mjs` (new), `deck/stopper-kinds.mjs` (new), `bin/pilot.mjs`, `deck/test/stoppers.test.mjs` (new), `GLOSSARY.md`, `GLOSSARY-LOG.md`, `scripts/test/glossary.test.mjs`, `docs/adr/0253-stoppers-recount.md` (new) | S1 (`storeItems`) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S2](slices/S2.md) |
| S3 | `--blocking` replays blocking questions under today's default rule | 3, 4 | `deck/stoppers-blocking.mjs` (new), `deck/stoppers.mjs` (flag), `deck/test/stoppers-blocking.test.mjs` (new) | S2 (`deck/stoppers.mjs`) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S3](slices/S3.md) |
| S4 | C2, C3 and C9 from the store | 1, 2 | `deck/stopper-kinds.mjs`, `deck/test/stopper-kinds.test.mjs` (new) | S2 (`deck/stopper-kinds.mjs`, `KINDS`) | `pilot:typescript-reviewer` | [S4](slices/S4.md) |
| S5 | C4-C8 from the logs and their rotations | 1, 2, 7, 8 | `deck/stopper-logs.mjs` (new), `deck/stopper-kinds.mjs` (import into `KINDS`), `deck/test/stopper-logs.test.mjs` (new) | S4 (`deck/stopper-kinds.mjs`, `KINDS`) | `pilot:typescript-reviewer` | [S5](slices/S5.md) |

S2 is the walking skeleton: argv → store union → one kind → window → printed line, read-only, through the real `pilot` binary.

## 9. Acceptance evidence

On a temp copy of the live store (L6), from the `feat/stoppers-recount` worktree:

1. `PILOT_DECK_DIR=$T node bin/pilot.mjs stoppers --from 2026-11-21T11:59:00Z --to 2026-12-03T12:00:00Z` prints nine kind lines. The bars: C1 62 19499 (spec 2); C2 201 9695 33; C3 39 5811 8; C6 8 33 1 (spec 1); C4 608 547 90 (its first row is after W1's start). C7's ledger 35 has rows from 2026-11-20, so its W1 count is at most 35.
2. The same with `--from 1970-01-01T00:00:00Z` prints C1 137 22004 (spec 2).
3. Adding `--blocking` prints `Blocked` 64/41/10891/34/13/3903 and `decision` 24/21/8608/17/13/7452 (spec 3).
4. `sha256sum` over `$T` before and after is identical (spec 4); no title appears in the output (spec 5); `--from x` exits 2 (spec 6).
5. `rm -rf "$T"`.

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 1 |
| S2 | planned | – | – | – | S1 | 1, 2, 4, 5, 6, 8 |
| S3 | planned | – | – | – | S2 | 3, 4 |
| S4 | planned | – | – | – | S2 | 1, 2 |
| S5 | planned | – | – | – | S4 | 1, 2, 7, 8 |
| stoppers-recount | planned | feat/stoppers-recount | – | – | S1, S2, S3, S4, S5 | 1-8 |
