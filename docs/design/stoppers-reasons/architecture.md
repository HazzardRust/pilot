# stoppers-reasons: `pilot stoppers` says why C6 and C7 stopped

## Overview

- **What changes**: `pilot stoppers` prints a reason line under C6 and under C7. Each lists every reason with its count, most common first. C6's line splits `letgo` from `failed`. A C7 refusal just before the deck started reads `deck starting`.
- **Why**: C6 (hand-offs failed or let go) and C7 (deck reads unanswered) are counted, but nothing says why. The hand-off trace run writes the reasons. Nothing tallies them.
- **What you'll notice**: two more lines in `pilot stoppers`' output, e.g. `C7 reasons deck timeout 12, unrecorded 11, deck starting 10, deck refused 6` (live logs, 2026-11-20 to 12-05).
- **Can it be undone**: Two-way door. The command reads only. Nothing is written or migrated.

## 1. Problem

`pilot stoppers` says C6 had 9 events and C7 39, but not whether they were the designed idle let-go, a deck that was still starting, a deck that was down, or a slow deck. Today the reasons have to be read by hand from `handoff-trace.jsonl` and `wrapper.log`.

## 2. Spec

| # | Behaviour | Evidence | Bar |
| --- | --- | --- | --- |
| 1 | Under its kind line, `pilot stoppers` prints `C6 reasons …` and `C7 reasons …`. Each lists every reason with its count, most common first (ties by name), so the top reason comes first. Only events in the window count, rotations included. *practitioner: an SRE reads the whole Pareto of causes, not only its head* | test: seeded rows with 3 of one reason and 1 of another, split across `.old` and live → the line starts with the commoner reason and `3`; a row outside the window is not counted | reason counts sum to the kind's count, 0 off |
| 2 | C6's reason line splits by step: `C6 reasons letgo <n> (<reason> <n>, …); failed <n> (…)`. C6's own count is unchanged (A1). | test: 5 `letgo` and 3 `failed` rows → `letgo 5` and `failed 3` on the line, `C6 8` on the kind line | 2 groups, both counts exact |
| 3 | A C7 `ECONNREFUSED` line at most 5 s before a `deck started` trace row reads `deck starting`. Any other refusal reads `deck refused`, a `TimeoutError` reads `deck timeout`, and anything else reads `deck error` (the codes of handoff-trace's `heldFor`). | test: one refusal 2 s before `deck started` and one 60 s after it → `deck starting 1`, `deck refused 1`; live run on a temp copy (§9) | 5000 ms inclusive (L3) |
| 4 | A row with no reason is counted under `unrecorded`, never dropped. For C6 that is a trace row with no `reason`, or one that fails handoff-trace's `REASON` shape. *(implied)* For C7 it is a refusal stamped before the trace's first row, where no deck start can be checked. | test: an old-shape `failed` row → `failed 1 (unrecorded 1)`; a refusal before any trace row → `unrecorded 1` | 0 rows dropped |
| 5 | *(implied)* A kind with 0 events in the window, or whose file is missing, prints no reason line. Only fixed codes and numbers are printed, never log text (ADR 0253). | test: a wrapper line carrying a marker string → the marker is absent from stdout; an empty window → no `C7 reasons` line | 0 marker hits |

## 3. Findings

- `deck/stopper-logs.mjs:112-127` C6 filters `step` `failed`/`letgo` off `handoff-trace.jsonl`. `:130-138` C7 matches `deck did not answer|deck read failed|ECONNREFUSED` in `wrapper.log` and calls `withGaps`, which keeps only `{at, minutes}`, so the line is gone before any reason is derived. `readLogs` (`:145-153`) already reads both files with their `.old`, once.
- `deck/stopper-kinds.mjs:102-116` `ledgerRows` is the one place events are filtered on the window. The tally belongs there, so the reasons count exactly the events the kind line counts.
- `deck/stoppers.mjs:40-42` `kindLine` prints one row. `:61-66` assembles the output.
- `deck/daemon.mjs:228` writes `{ step: 'deck started', root, version }` to the trace, and this is on the base. It does not depend on handoff-trace.
- The cut rests on these parts of handoff-trace (signed 718aead7, `origin/feat/handoff-trace` at 4db3985, not landed):
  - `REASON` exported from `hooks/lib/wrapper-log.js:22`.
  - The reason codes rows carry (`deck/run-look.mjs:216` `HELD`, `:325` `idle`, `deck/trace.mjs:66-74` `stalled before <step>`, `no trace`).
  - The new `mod: deck read cleared: the deck did not answer: <what> after <ms> ms` line, which C7's regex already matches.
  - Its `heldFor` mapping (`run-look.mjs:238`), whose codes C7 reuses.
  - handoff-trace does not touch any file this run owns.
- **Live probe** (2026-12-05, `~/.claude/pilot`, read only):
  - C7 has 39 lines: 27 `ECONNREFUSED` and 12 `TimeoutError`.
  - 10 refusals fall 0.3-2.8 s before a `deck started` row. The next nearest is 10152 s.
  - 11 refusals (2026-11-20 to 11-23) predate the trace's first row (11-26T10:54:21Z).
  - 6 (12-03 07:23-10:57) came hours from any deck start: the deck was down.
  - So the expected tally is deck timeout 12, unrecorded 11, deck starting 10, deck refused 6. This tally supersedes the ticket's evidence ("25 of 37 deck starting"), which does not hold.
  - C6 has 9 rows (5 `letgo`, 4 `failed`). None carries `reason` yet.

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| the recount CLI | `main(argv, { dir, out, err })` | `reasonLine(row)`, the output's order | in-process (temp store dir) |
| the ledger | `ledgerRows(sources, window)` | the window filter, now also the reason tally | in-process |
| the log kinds | `LOG_KINDS`, `readLogs(dir)` | C6's reason/step per event; C7's line → code, the boot window | local-substitutable (seeded files) |

Deletion test: a separate tally module would have one caller and repeat `ledgerRows`' window filter, so the tally goes into `ledgerRows`. All three modules earn their keep. No fold slice.

## 4. Ubiquitous language

- **reason code**: a short lower-case literal from a fixed set, never log or user text (handoff-trace L2).
- **reason line**: `C6 reasons …` / `C7 reasons …`, printed under the kind line.
- **deck starting**: a refusal at most 5 s before a `deck started` trace row. The session raced the deck's boot.
- **unrecorded**: an event whose record cannot give a reason, because it predates the field or the trace.

## 5. Locked decisions

- **L1** (user, itm_faea38970275) Depth "forks": only decisions whose answers change the deliverable are posted.
- **L2** (user, itm_2698dbb9f2a6: "Every reason") The whole tally is printed, sorted, rather than the top reason alone. The top reason still comes first. Rejected: top only, which hides the second cause (C7: 12 against 11).
- **L3** The boot window is 5000 ms, inclusive, and the refusal must come before the `deck started` row. Rationale: live gaps are 0.3-2.8 s, and the next nearest is 10152 s, so any value from 3 s to 10000 s gives the same tally. Rejected: matching a start after or before the refusal, which would call a refusal to a deck that just restarted "starting".
- **L4** A C6 reason is printed only if it passes `REASON`, imported from `hooks/lib/wrapper-log.js`. Rationale: the reader checks against the same gate as the writer, so no second list can drift. Rejected: a whitelist copied from `HELD` and `trace.mjs`, which goes stale when handoff-trace adds a code.
- **L5** C7's codes reuse `heldFor`'s `deck timeout` / `deck refused` / `deck error`, plus `deck starting` and `unrecorded`. These are classified in `stopper-logs.mjs` by regex on the line, and the line never leaves the module (ADR 0253).
- **L6** No inference: a pre-reason `letgo` row reads `unrecorded`, not `idle`. Rationale: spec 4 counts what was recorded. Rejected: back-filling `idle`, which would make one row's reason depend on a rule elsewhere.
- **L7** Base `hazzardrust-pilot`. S1 (C7) stands on the base alone. S2 imports `REASON` and so runs only after handoff-trace lands.
- **L8** The run's ADR is `docs/adr/NNNN-stoppers-reasons.md` (ADR NNNN). It amends ADR 0253 L5: reason codes are fixed labels.

## 6. Assumed decisions

- **A1** (spec 2, itm_55836d703343) `letgo` stays in C6's count, and the reason line shows the split. Trade: C6's headline still mixes the designed idle path with failures. Rejected: C6 counts `failed` only (9 → 4), which breaks comparison with ADR 0253's C6 numbers.
  Answer: Keep in C6, split on reason line (user, itm_55836d703343).

red team: S1 first read C6's `REASON`, which is not on the base, so the skeleton would have waited on handoff-trace. The cut now goes C7 first (no handoff-trace dependency) and C6 second.
red team: C7's `withGaps` maps rows to `{at, minutes}`, which drops the line. S1 must attach `reason` before `withGaps` or carry it through. S1's behaviour 1 fails if the reason is lost.
red team: the two slices share `stopper-logs.mjs`, `ledgerRows` and `reasonLine`, so S2 comes after S1 and builds no second tally. S1 makes the tally generic (`group` optional), and S2 only sets `group` on C6 events.
red team: C7 reads the trace from `sources.logs['handoff-trace.jsonl']`. A missing trace makes every refusal `unrecorded` and leaves C7 present. S1 tests that.
  Verdict: stands — C6's ledger number stays what stoppers-recount landed; the user answered the default

## 7. Out of scope

- The boot race fix (itm_3868ba78afa0).
- Reasons for C1-C5, C8 and C9.
- Minutes per reason.
- A `--json` output (ADR 0253 rejects it).

## 8. Slices

Width 1; longest stem 2

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | C7's reason line names why the deck did not answer | 1, 3, 4, 5 | `deck/stopper-logs.mjs`, `deck/stopper-kinds.mjs`, `deck/stoppers.mjs`, `deck/test/stopper-reasons.test.mjs` (new), `docs/adr/NNNN-stoppers-reasons.md` (new) | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S1](slices/S1.md) |
| S2 | C6's reason line splits let-go from failed | 1, 2, 4 | `deck/stopper-logs.mjs`, `deck/test/stopper-reasons.test.mjs` | S1 (`stopper-logs.mjs`, `ledgerRows`' tally, `reasonLine`) | `pilot:typescript-reviewer` | [S2](slices/S2.md) |

## 9. Acceptance evidence

1. On a temp copy of `~/.claude/pilot` (deck.json, archives, `handoff-trace.jsonl*`, `wrapper.log*`), run `PILOT_DECK_DIR=$T node bin/pilot.mjs stoppers --from 2026-11-20T00:00:00Z --to 2026-12-05T12:00:00Z`. It prints `C7 reasons deck timeout 12, unrecorded 11, deck starting 10, deck refused 6`, or the live numbers on the day of the run, which QA re-derives with the §3 probe (spec 1, 3, 4).
2. The same run prints `C6 reasons letgo 5 (unrecorded 5); failed 4 (unrecorded 4)` before handoff-trace's rows exist. After it lands, new rows carry their codes (spec 2, 4).
3. No line of the output contains `ECONNREFUSED`, `lane:` or `mod:` (spec 5).

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 1, 3, 4, 5 |
| S2 | planned | – | – | – | S1 | 1, 2, 4 |
| stoppers-reasons | planned | feat/stoppers-reasons | – | – | S1, S2 | 1-5 |
