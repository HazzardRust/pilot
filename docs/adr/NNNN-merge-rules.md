---
status: proposed
date: 2026-12-26
tags: [ci, gate, integrate, spawns, test-selection]
supersedes: [0244]
superseded_by: []
paths: [scripts/checks.mjs, scripts/gate.mjs, scripts/integrate.mjs, scripts/land.mjs, scripts/select-tests.mjs, scripts/sync.mjs, scripts/test-cli.mjs, scripts/test-ledger.mjs, deck/lineage.mjs]
---
# The merge's own tests decide an integrate, fewer of them run, and a process count only warns

We decided that `pilot integrate` takes a slice whose merge passes its tests here, whatever the host said of the tip
before it, that those tests stop at widely shared files, and that no process count makes a gate red. The landing is
unchanged: `pilot land` still refuses a tip whose host checks are not green.

## Context

One merge ran all 7,394 tests green and was refused for starting 81 processes too many. The next was refused because the
host's Windows check was red on the feature branch for the same count. About 20 minutes went on each. Every slice that
adds tests also had to edit the two ceilings in `scripts/gate.mjs`, and a change to that file runs the whole suite.

Most merges also ran the full suite: 344 of 459 recorded integrate runs, 217 of them because the selection was too long for
one command line. The median selection was 494 test files, and most of those came through a few small shared files:
`scripts/edge-cases.mjs` alone is reached by 654 of 919 test files.

## Decision

- **L1** Over `SPAWN_CEILING` or `GIT_CEILING` the gate prints `warning: spawns over <n>` or `warning: git over <n>`, and
  its exit code is the suite's. A leftover process and a home store changed with no live deck stay red.
- **L2** A red host tip refuses no slice. The merge's line ends `; merged over checks red at <sha7>: <names>`. This ends
  ADR 0201 L4's integrate refusal and its L11 for integrate, all of ADR 0244, and ADR 0282's proof forms.
- **L3** A `Fixes:` trailer is still accepted and recorded, and nothing proves it. `pilot.fixproof` is no longer read.
- **L4** ADR 0201's landing gate stands: `checkedTip` in `scripts/land.mjs`, held by `scripts/test/land-checks.test.mjs`.
- **L5** `pilot integrate` selects at a scope of its own, `merge` (`PILOT_TEST_SCOPE`). Imports are followed from every changed
  file, but not past an unchanged file that more than `HUB_TESTS` (100) tests reach, a **hub**; names are matched for changed
  files and reached files that are not hubs. A changed script or TypeScript module, a deleted one included, whose tests all lie past a hub is followed past it. A changed `.md` file adds the tests that quote its top folder. The whole-tree
  tests always run. A trigger file, a changed script no test reaches and an overlong selection still run the full suite.
- **L6** At that scope the test paths are passed relative, so about 700 fit where about 300 did. The first stays absolute:
  the leftover census and `pilot gc` know a checkout's test run by a path on its command line.
- **L7** A merge's scope line ends `; deferred: tests past a hub`. Its ledger row stands for another integrate of the same tree
  and for nothing else: QA, a slice gate and the gate1 check run their own. An older pilot reads `deferred` and refuses it too.
- **L8** The default selection and the slice scope are unchanged. `pilot land` and `pilot sync` select at the default.
- **L9** One function, `testsFor` in `scripts/test-ledger.mjs`, answers whether the tests run, for `pilot test`, `pilot integrate`,
  `pilot sync`, `pilot land` and the gate1 check, and each prints its one line: `tests reused: <where> <sha7> (<why>)` or
  `tests run: <why>`. This replaces the match of ADR 0229 L4.
- **L10** The same code is the same tree, or one that differs by the run's own `docs/design/<slug>/run.json` alone, the rule a
  landing's checks already hold (`recordAlone` in `scripts/checks.mjs`). Before a run is reused over a changed record, the
  repository's own `scripts/vocabulary.mjs`, where it has one, reads that file; a refusal runs the tests. The gate1 check takes the exact tree only.
- **L11** The newest run of the same code decides. A red one of any size runs the tests, whatever was green before it. A green one
  counts when it was a full run with nothing left out, a selection that fell back to the full suite included, or when it was the
  asked selection since the same code. A slice's or a merge's selection never stands for a full run. Nor does a run on Windows with no
  `cargo`, whose Rust tests did not run.
- **L12** `pilot land` asks before it installs or tests. The merged result has to be the proved code, from the ledger or from
  green CI, so a pilot branch that moved to other code runs the tests. After a red run here, CI's proof is not taken and the full suite runs.

## Consequences

A feature branch can stay red on the host across several slices, and a check only the host runs is caught at the landing
rather than at the next slice. A creeping process count is seen only by who reads the gate's output.

A test that depends on the clock, the network or this computer's load is hidden by a reused green run until the next change.
So is a repository's own test, other than the vocabulary guard, that reads a run record.

Replayed over 458 recorded integrate runs, the built rule selects a median of 211 test files, a full run counted as every
file; 127 runs are still full, 89 for a trigger file and 38 for a script no test reaches. Of 39 red runs with a named
failing file and no green run on the same tree, it selects none of the failing files in 6, against 5 under the default
selection. Such a break is now found by QA, by CI, or at the landing.

## Alternatives considered

- Raising the ceilings by hand or at the landing: it keeps a refusal that finds no fault in the code.
- Keeping the Fix proof as an option: 280 lines with nothing left to refuse.
- Following direct importers only: a median of 125 files, but 15 of the 39 red runs missed.
- Narrowing the default selection too: `pilot land` uses it once CI has proved a tree, so the landing would check less.
