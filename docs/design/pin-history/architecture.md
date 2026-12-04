# pin-history: prompt pins without their dated history

## Overview

- **What changes**: Each prompt pin in the tests becomes one number with one comment citing an ADR. The 176 dated history lines move once, verbatim, into that ADR and stay frozen. Three old tests that forced every raise to append a line go. A guard test refuses a new one. A raise's reason goes in its commit message.
- **Why**: Every feature that grows a prompt appended a line at the same spot. Two features in flight conflicted there on every base merge, as four runs reported.
- **What you'll notice**: Two features raising different pins merge clean; two raising the same pin conflict on one line, settled by re-measuring.
- **Can it be undone**: Two-way door; tests and one ADR change, no code or prompt.

## 1. Problem

Four runs reported merge friction on these pins (audit F2: "the 10088 prompt pin collides on every base merge", "needs a hand trim on every base merge"). The test file is 275 lines, 40 commits since 2026-11-01, most of them history lines. The queued process-records and itm_ddbd9b006a99 both raise pins; whichever lands second rebases through this.

## 2. Spec

| # | Behaviour | Evidence | Bar |
| --- | --- | --- | --- |
| 1 | The pin tests carry one number per pin and no dated history. | `grep -cE "raised it\|lowered it\|to the measured" <file>` on `scripts/test/measure-prompt.test.mjs`, `scripts/test/qa-preview.test.mjs`, `deck/test/read-brief.test.mjs`, `deck/test/read-one.test.mjs` | 0 for each (now 138, 35, 1, 1) |
| 2 | The existing history lives in one ADR, moved verbatim, and every pin cites it. | the ADR's history section; `ADR NNNN` beside each pin | 4 prompt pins (pilot, explorer, architect, QA) each with the citation within 3 lines above its assert; every moved line present in the ADR (`diff` of the removed lines against the ADR's section is empty) |
| 3 | Two commits raising different pins merge without conflict. | `git merge-tree --write-tree A B`, A raising the pilot pin, B the QA pin; and A against C raising the architect pin (same file) | exit 0 both times (practitioner: git maintainer, merge-tree is the merge with no worktree) |
| 4 | Two commits raising the same pin conflict on that pin's one line only, resolved by re-measuring. | `git merge-tree --write-tree --name-only` on two pilot-pin raises | exit 1, 1 conflicted file, 1 conflict hunk of 1 line a side |
| 5 | A new history comment beside a pin turns the suite red, and says where a raise's reason goes. | `node --test scripts/test/pin-history.test.mjs` on a planted `// x raised it from 1 to the measured 2` line | 1 failure naming the file:line and "the commit message"; 0 with it removed |
| 6 | A raise's reason is read from git, not the file. | `git log -L '/own <= /,+1:scripts/test/measure-prompt.test.mjs'` named in the file's pin comment | at least 1 commit printed, the slice's own (practitioner: performance-budget maintainer, the budget is data and its log is VCS) |

Spec 1-3 are the ticket's three lines sharpened; 4-6 are implied by them (L1, A1).

## 3. Findings

- `scripts/test/measure-prompt.test.mjs:101-267`: three pin tests (pilot `own <= 12470` at :226, explorer `2513.25` at :244, architect `10805.5` at :274), each preceded by its history (pilot :105-219, 115 lines; explorer :229-237; architect :247-267). :103 still names QA's budget as 4357.25 (stale; the QA pin is 5314).
- `scripts/test/qa-preview.test.mjs:44-78`: QA history, 35 lines; pin `own <= 5314` at :86.
- `deck/test/read-brief.test.mjs:90`, `deck/test/read-one.test.mjs:71`: one history comment each on the `deck_read` schema byte pin (548).
- **The history is enforced by tests** (the root cause): `scripts/test/cd-shape-wording.test.mjs:26-48` ('the pins move by the wording'), `scripts/test/landing-wording.test.mjs:21-32` ('the pin moves by the wording'), `scripts/test/report-record-wording.test.mjs:19-31` ('the pin moved by the clause alone') each parse the history and assert the pin equals the newest history line's measure. Any raise without a history line is red, so every raise appends.
- `agents/pilot-implementer.md:73-74`: a slice changing a crew prompt reads "its own share, pin and headroom off `node scripts/measure-prompt.mjs`"; it says nothing about history lines, so no prose changes.
- ADR numbering: a run names `docs/adr/NNNN-<slug>.md`; the landing renumbers it and rewrites `ADR NNNN` citations in the files the feature changed (ADR 0167, `scripts/adr-allocate.mjs`), so the pin comments may cite `ADR NNNN`.
- Merge mechanics: git conflicts when both sides change the same or adjacent lines. The four prompt pins sit in separate tests (≥18 lines apart) or files, so separate raises are separate hunks once no shared append point exists.

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Prompt pin | `test('<agent> … pin')` asserting `own <= <N>` over `measure({ root, home })` from `scripts/measure-prompt.mjs` | nothing; deletion test keeps each pin (it is the budget) and deletes the three history-parsing tests (they test frozen text) | in-process |
| Pin-history guard | `scripts/test/pin-history.test.mjs`: one test over `scripts/test/*.test.mjs` and `deck/test/*.test.mjs` comment lines | new; replaces the three parsers' role with its inverse | in-process |

No fold changes code beyond the slice.

## 4. Ubiquitous language

- **Pin**: a test's `<=` bound on a measured size (prompt tokens or schema bytes).
- **History line**: a dated `//` comment recording one pin move; after this run, only in the ADR.
- **Raise**: a commit that moves a pin; its message carries the reason.

## 5. Locked decisions

- **L1** No grilling (itm_0b50025f2c9f, user's answer). The spec is the ticket's lines sharpened.
- **L2** The history moves once, verbatim, into `docs/adr/0251-pin-history.md` under `## Pin history (frozen)`, one subsection per pin. Rejected: deleting it outright (four runs' reasoning lost; git blame on deleted comments is awkward to read).
- **L3** The three history-parsing tests are deleted, each file's other tests kept. Their facts are frozen in the ADR. Rejected: retargeting them at the ADR (they would test text nobody edits, and the pin == newest-line check is what forces every append).
- **L4** The pins stay one test per agent where they are. Rejected: one `PINS = { … }` table (raising two pins edits adjacent lines, which git conflicts on; worse for spec 3).
- **L5** The deck `deck_read` schema pin comments go too (found, build-now): same pattern, two lines.
- **L6** The guard (spec 5) is a test, not implementer prose: the red message teaches, and the prompt pays nothing.

## 6. Assumed decisions

- **A1** *assumed*: a future raise's reason goes in the commit message (`git log -L` is the history); the ADR's log is frozen and nobody appends. Tradeoff: the reason is one command away, not beside the number. Rejected: an append-only log in the ADR (two features append at one EOF and conflict, the problem moved, not removed); a line in the run's own `notes.md` (scattered, unfindable from the pin). This narrows draft spec 2's "one log the pins cite" to a frozen log.
  Verdict: stands — three queued tickets raise pins at once (process-records, itm_ddbd9b006a99, rune-polish); an append-only log would conflict at its end as the paragraphs do today
- **A2** *assumed*: pins stay exact (the measured number), so two raises of the same pin still conflict on one line (spec 4). Tradeoff: a one-line re-measure per collision. Rejected: headroom budgets rounded up (fewer raises, but growth under the headroom goes unseen, a change to the pin policy beyond this ticket).
  Verdict: stands — the user asked for conflict-free merges of different pins, not looser pins; headroom is a ticket of its own if wanted

## 7. Out of scope

- Changing any pin's number, the measure in `scripts/measure-prompt.mjs`, or the pin policy.
- Pins other than the four prompt pins and the `deck_read` schema pin.
- Implementer or pilot prose about pins.

## 8. Slices

Width 1; longest stem 1

| Slice | Delivers | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- |
| S1 The pins carry one number and cite the frozen history (walking skeleton) | 1, 2, 3, 4, 5, 6 | `scripts/test/measure-prompt.test.mjs`, `scripts/test/qa-preview.test.mjs`, `deck/test/read-brief.test.mjs`, `deck/test/read-one.test.mjs`, `scripts/test/cd-shape-wording.test.mjs`, `scripts/test/landing-wording.test.mjs`, `scripts/test/report-record-wording.test.mjs`, `scripts/test/pin-history.test.mjs` (new), `docs/adr/0251-pin-history.md` (new) | – | `pilot:typescript-reviewer` | [S1](slices/S1.md) |

red team: walked S1's first behaviour against the files. Found the three history-parsing tests (would go red on the deletion; now owned, L3) and the stale "4357.25" at measure-prompt :103 (rewritten in the pin comment). Attacked: spec 3 with pins in one file (separate hunks, ≥18 lines apart, holds); the guard matching its own regex literal (it reads `//` comment lines only); the landing's ADR renumber reaching the citations (it rewrites changed files, which these are). Nothing else found.

## 9. Acceptance evidence

1. `grep -cE` prints 0 on the four pin test files.
2. The ADR's frozen section holds every removed line; each pin's comment cites it.
3. `git merge-tree --write-tree` of two different-pin raises exits 0; of two same-pin raises exits 1 with one one-line hunk.
4. A planted history line turns `pin-history.test.mjs` red; `npm test` green without it.
5. `git log -L` on the pilot pin shows the slice's commit.

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Delivers |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | feat/pin-history-s1 | – | – | – | 1-6 |
| pin-history | planned | feat/pin-history | – | – | S1 | 1-6 |
