# Design notes: build-in-layers

Handed over 2026-12-24 at the architect's context notice.

## Done
- Research, the accepted spec, §3 to §7, a draft cut in §8.
- Four questions posted: itm_eb926009937b (merge), itm_cbeab374b888 (A1), itm_ee4f2e7bbd3a (A2), itm_71f7594f3454 (QA target; closed, L8).

## Not done, in order
0. Post A8 as a question: running the unlanded deck affects every session on this computer. `agents/pilot-qa.md` tells QA to use a scratch deck and a scratch clone for this package, so QA's brief must state the exception. `brief.md` carries L8 too.
1. Settle A2. The user sees layers and slices as two different things, so "Part" and L4's one-id rule may need the deck to say which each part is.
2. Write §2.1, the red team in §6, §9, §10 and the Reviewers and File columns of §8.
3. Write `slices/S1.md` to `S3.md` and `docs/adr/NNNN-build-in-layers.md` (it amends ADR 0168's count rule, ADR 0037's 60-line cap; ADR 0062 is touched).
4. Run check-slices on `slices/` and `architecture.md`. Neither has been run.
5. Write `brief.md`: no known flaky tests were handed over; `pilot live-root` prints `C:\Users\jrylk\.claude\pilot\live untrusted`.
6. Wait for the verdicts, then the routine red. No full test suite: the computer is shared.

## Design worked out but not in the artefact
- **§8 check** (S3): a plan of 2 or more parts has a `Why separate` column. Each cell opens with `too big`, `independent`, `risky first`, `shared part` or `join`. A `shared part` blocks at least one other; a `join` names at least 2 blockers. Two rows where neither is reached through `after` may share no backticked path, a folder counting as its files.
- **Where layers meet** (line 4): the join's own file states the seam in its Interface, and both layers name it as `S<n>'s <symbol>`. It exists before either starts.
- **Skill**: keep the "what can a person see" test and drop thinness, one risk per slice, and walking skeleton first. That removes the contradiction without a second rule set. Keep the headings `## Anatomy of a slice` and `## Sizing` and the 12 fields: `scripts/test/slice-interface.test.mjs` reads them.
- **Line 7**: the implementer already commits `wip:` and hands off. Missing: a successor may continue its predecessor's worktree and branch, and `rules/vertical-execution.md` says re-cut.
- **Comparison** (S2): similar size means half to double the changed lines. Time is agents' working time, plus Gate 1 to Gate 2 where recorded. Usage is output tokens of agents tied to the run. Faults are `Review:` rows' fixed counts plus the record's fixed findings. Also show expected against actual lines, the builder's peak context and agents per part, which correct A4. After the fifth, the pilot asks the user about slices.
- **Layer-built** is told by an `Expected size:` line in §8. This plan avoids that exact line so it is not counted.
- `deck/store-items.mjs:178` is where Gate 1 gaps are joined; `planOf` is at :667.
- `bin/pilot.mjs` is 836 lines, past the 800 bar the tests describe; check `scripts/test/line-bar.test.mjs` for its exception before adding help text.

## Edge cases found
- An old plan has no size: the count rule applies.
- A Gate 1 with a missing, zero or unreadable size.
- A past run whose transcripts are gone, or no past feature of similar size.
- An old plan re-cut after this lands has no `Why separate` column, so the check refuses it until one is added.
- A builder that hands over twice.
- My count of past features with `Review:` rows returned 0, yet deck-never-blocks S17 carries them, so the query was wrong. Read them with `scripts/review-stats.mjs`' parser.
