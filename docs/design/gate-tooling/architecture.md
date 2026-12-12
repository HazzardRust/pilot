# gate-tooling: a red tip takes a fix on the repository's own runner; the word guard runs first in CI

## Overview

- **What changes**: A red feature branch can take its fix in more ways. The proof runs the repository's own test command. A fix may edit the failing test, pass the whole suite, or show its own green CI run. CI checks banned words before the long test run.
- **Why**: Four runs stopped on a red branch no change could repair, each needing a hand merge. A banned word costs a whole CI run.
- **What you'll notice**: `pilot integrate` takes `Fixes: <check>: suite` and `Fixes: <check>: ci`, and reads `git config pilot.fixproof`. Refusals list the accepted forms; a conflict names its files. `pilot checks --leg` answers on self-hosted runners.
- **Can it be undone**: Two-way door. A revert brings back today's proof. Nothing stored changes shape.

## 1. Problem

A feature tip goes red on CI and `pilot integrate` then takes only a slice that proves it fixes the red. Today the only proof is one test file that fails at the tip under a hard-coded `node --test` and passes on the merge, unchanged. A vitest or Playwright red, a fix inside the failing test, a red that lives only in CI (a workflow step, a runner package) and a red that no single test holds (a spawn ceiling) can be fixed by no slice, and every later slice is refused too. Each case became a "merge by hand?" question (GitHub #244; land-pulls-main f798732, itm_8d6f376f92ad). Separately, CI runs the whole suite before the vocabulary guard reports a retired word (#251).

## 2. Spec

| # | Behaviour | Evidence and bar |
| --- | --- | --- |
| 1 | The proof runs `git config --local --no-includes pilot.fixproof "<cmd> [{file}]"` (whitespace-split argv, `{file}` substituted or appended as its own argument, no shell); unset, `node --test -- <file>` as today. *assumed A1; L10* | Fixture repo whose test fails at the tip and passes on the merge only under a configured `node runner.mjs {file}`: refused unset, integrated set; red before, green after. 1 test, 3 OSes in CI. |
| 2 | With `pilot.fixproof` set, `**/*.spec.{js,mjs,cjs,ts,mts,cts}` is a Proof test too; `TEST_GLOB` itself is unchanged. *assumed A2* | Test: `e2e/x.spec.ts` refused "not a test file" unset, accepted set. 2 cases. |
| 3 | A slice that edits its Proof test integrates when the tip's version fails at the tip, the slice's version passes on the merge, and a `Reviewed-by:` verdict not starting `block` names the file. *assumed A3* | Fixture: integrated with that line; refused with only a verdict not naming it, refusal naming the missing line. 2 cases, 0 pushes on the refusal. |
| 4 | `Fixes: <check>: ci` integrates when `<check>` failed at the tip and the host shows `<check>` passed on the slice tip's sha; pending, absent or failed there is refused; a slice that changes a CI file needs the A3 review line naming it. *L11* | Stubbed host test: pass integrates; pending, absent, fail refused, each naming why. 4 cases. |
| 5 | Every Fix refusal names the accepted proof forms (test file, edited test plus review, `suite`, `ci`). | A test reads the line of each refusal (no claim, malformed claim, and each proof's refusals) and finds all 4 forms. ≥ 8 refusal lines. |
| 6 | `.github/workflows/gate.yml` runs `node scripts/vocabulary.mjs check` as its own step between `Install dependencies` and the logind step / `Test suite`; `vocabulary-guard.test.mjs` stays. | `gate-workflow.test.mjs` pins the step order (red before, green after); 1 pin; the feature PR's CI log shows the step before `Test suite`, within 60 s of job start. *practitioner: CI maintainer, the cheap check first* |
| 7 | `pilot integrate`'s "the merge stopped" line names the conflicting files. | Fixture conflict on 2 files: both names in the line; the tree is left as it was. 1 test. |
| 8 | `pilot checks --leg <os>` on a commit with no `gate (<os>)` and no bare `gate` job reads the commit's whole verdict as a plain Check line, not `none`. *assumed A4* | `checks.test.mjs`/`checks-cli.test.mjs` with self-hosted job names (`unit`, `e2e`): red → exit 1, green → exit 0, not exit 5. 2 cases. |
| 9 | `Fixes: <check>: suite` integrates when the repository's test command (`testCommand`, full) fails at the tip and the integrate gate, full and never reused, passes on the merge. Covers the spawn-ceiling red. *L9* *practitioner: release engineer, a red the suite holds but no file does* | Fixture: suite red at tip, green on merge, integrated; green at tip refused "passes at"; QA replays f798732 in a throwaway tree (exit ≠ 0, `spawns over`). 2 tests, 1 replay. |

f798732 against the draft: lines 3 and 4 do not cover it. No file fails there (lines 1/3 refuse "passes at"), and line 4 needs CI on the slice tip, which `gate.yml` never starts for a slice push. Line 9 is the missing line.

## 3. Findings

- `scripts/fix-proof.mjs:66-71` `runProof`: `spawnSync(process.execPath, ['--test', '--', file])`, no shell, 10 min timeout (verified on a5741938). `outOfBounds` :54-63 bounds the path against `TEST_GLOB`; `proveAtTip` :79-108, `proveOnMerge` :114-125 (refuses "the slice changes" :118).
- `scripts/integrate.mjs` is 787 lines; `scripts/test/line-bar.test.mjs` fails a top-level `scripts/*.mjs` over 800. Red gate :513-537 (no-claim refusal text :532); slice merge :555-561, "the merge stopped" :560; proof merge run :574-577; gate run :578-594 via `provenRun`/`runChosen` (`since` selects `test:changed`).
- `scripts/integrate.mjs:223-233` `testCommand`: `npm test`, `test:changed` with since, else `git config --local --no-includes pilot.test`, never argv (ADR 0110). The same config reading is the pattern for `pilot.fixproof`.
- `scripts/select-tests.mjs:25` `TEST_GLOB` also drives `gate.mjs:181` selection and `count-spawns.mjs:27`: widening it changes this repo's gate.
- `scripts/checks.mjs:36-60` `checksAt`: with a leg, `gate (<leg>)` else bare `gate`, else no checks → `none`. `host.checks(sha)` returns `{ name, outcome }[]`.
- `scripts/merge-generated.mjs:119` `conflictPaths(left, why)` formats a file list.
- `scripts/trailers.mjs:16` `RECORDED_KEYS` Evidence, Reviewed-by, Fixes; Reviewed-by is `<reviewer>: <verdict>` (:48).
- `.github/workflows/gate.yml`: triggers are PRs to main/`feat/**`/`*-pilot`, pushes to main/`*-pilot`, schedule, dispatch; a slice branch push runs nothing. `scripts/test/gate-workflow.test.mjs:215-233` pins the run steps in order.
- Prose naming the Fix form: `agents/pilot-implementer.md:210`, `agents/pilot-co-pilot.md:49-58`, `skills/pilot-ci/SKILL.md:10,47`; pins in `integrate-fix.test.mjs`, `integrate-checks.test.mjs`.
- `docs/design/red-tip-fix/` and ADR 0244: the Fix proof this run widens; ADR 0201 L11 (no override path) stands.
- Overlap: `feat/land-pulls-main` edits `scripts/gate.mjs` (ceilings); `feat/deck-shows-every-ask` has no non-doc diff. Our stem's tests add spawns, so it re-pins `SPAWN_CEILING`; whichever lands second re-pins.

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Fix proof (`scripts/fix-proof.mjs`) | `fixClaim`, `proveAtTip`, `proveOnMerge`, `proofCommand`, `ACCEPTED` | runner config, glob widening, all four proof forms, refusal wording: kept out of integrate (787/800) | local-substitutable (git, node in a scratch repo); host stubbed |
| Integrate (`scripts/integrate.mjs`) | `integrate(branch, opts)`, unchanged | calls the proofs; names conflicts | local-substitutable |
| Checks (`scripts/checks.mjs`) | `checksAt({ host, sha, leg })`, unchanged signature | the leg fallback | true external behind `host.checks`, stubbed |
| Gate workflow (`.github/workflows/gate.yml`) | its run steps, in order | — | true external (GitHub Actions); pinned by text |

Deletion test: deleting `fix-proof.mjs` puts every proof form back into integrate, past its 800 bar: it earns its keep. No shallow module; no fold slice.

## 4. Ubiquitous language

- **Proof form**: one of four ways a `Fixes:` claim is proved: a test file, an edited test plus review, `suite`, `ci`.
- **Proof command**: the argv a test-file proof runs, `pilot.fixproof` or `node --test --`.
- **Suite proof**: the repository's full test command red at the tip and green on the merge.
- **CI proof**: the claimed check passed on the slice tip's own host checks.
- **Review stand-in**: a `Reviewed-by:` verdict naming the file, standing in where an experiment cannot (an edited test, a changed CI file).

## 5. Locked decisions

- **L1**: one trailer form, `Fixes: <check>: <proof>`, `<proof>` a test file, `suite` or `ci`; an edited test is detected, not declared. Rejected: new trailer keys, which `RECORDED_KEYS` and every reader would have to learn. `suite`/`ci` cannot be test files (no extension).
- **L2**: every form lives in `fix-proof.mjs`; `integrate.mjs` stays ≤ 799 lines, the no-claim text moving out of it. Rejected: logic in integrate (787/800).
- **L3**: the glob widens only inside the proof; `TEST_GLOB` is untouched. Rejected: widening `TEST_GLOB`, which changes `gate.mjs` selection and the spawn census.
- **L4**: integrate only reads host checks; it starts no CI and makes no host write. Rejected: integrate dispatching a workflow.
- **L5**: a suite proof's merge run is full and never ledger-reused or selected. Rejected: `test:changed`, which can skip the census that holds a ceiling red.
- **L6**: `--leg` falls back to the whole verdict, printed as a plain Check line (it is the whole commit's verdict, so `parseCheckLine` reading it is true). Rejected: a `pilot.leg` setting, a second knob for one fact.
- **L7**: ADR 0201 L11 stands: each form is an experiment or a host read; the review stand-in is the one agent-asserted step, and only where no experiment exists.
- **L8**: depth is forks (the user, itm_aadd1e328a1d): questions are posted only where the paths fork; the rest stand assumed.
- **L9** (the user, itm_49d54cb94332): line 9, the suite proof, is in; the spec is 9 lines. Costs one extra full suite at the tip per suite fix. Rejected: line 4 alone, which f798732 could not meet.
- **L10** (the user, itm_ef00363209e9): the Proof command spawns by argv, no shell, from local config only (`--local --no-includes`), whitespace-split with no quoting, and the path is also bound to the safe charset `[A-Za-z0-9._/@+-]`. Costs Windows `.cmd` shims (`npx`, `npm`): a config names `node <cli path>`, and a command that does not start is refused naming that. Rejected: a shell, which puts an agent-supplied path into a command line.
- **L11** (the user, itm_eef1b1fe71a5): CI reaches a slice tip by the implementer's `gh workflow run <workflow> --ref <slice>` where dispatch exists; integrate only reads (L4). Rejected: a slice-branch push trigger, which charges CI to every slice.
- **L12** (the user, itm_4061f96f3cce): #244's Stop-hook successor loop is out of this run, its own ticket.
- **L13** (the user, itm_905f07bbb082): QA runs scratch fixture repositories and the feature PR's CI run, plus the f798732 replay.
- The run's ADR is `docs/adr/NNNN-gate-tooling.md` (ADR NNNN), amending ADR 0244 L3/L5; the landing numbers it.

## 6. Assumed decisions

- **A1**: the Proof command comes only from `pilot.fixproof`; no derivation from `package.json` or `pilot.test`. Trades one config line per vitest repo; rejected derivation, since `npm test -- <f>` here is `gate.mjs <f>` and would silently change every repository's proof.
  Verdict: stands — the ticket's line 1 offers a configured command or a derived one; no queued ticket or recorded preference asks for derivation, and a silent change to every repo's proof is the larger risk
- **A2**: `*.spec.*` widens only with `pilot.fixproof` set (the repo has named its runner). Rejected: a second glob key.
  Verdict: stands — TEST_GLOB is shared with gate.mjs, whose ceilings land-pulls-main is re-pinning; widening only under pilot.fixproof leaves that run untouched
- **A3**: the review stand-in is a `Reviewed-by:` whose verdict names the file and does not start `block`. A bare Reviewed-by is on every slice, so it would prove nothing. Rejected: requiring the edited test also red at the tip, which refuses a fix whose test was the bug.
  Verdict: stands — the user chose the stricter path on the same trust line (No shell, itm_ef00363209e9); a named-file review also covers a ci fix that edits its own check
- **A4**: line 8 is read as "answer with the whole verdict", not "make the skills name another leg".

Security frontier: `pilot.fixproof` is set by whoever writes `.git/config`, the same principal as `pilot.test` and `npm test` today, read `--local --no-includes`. The new untrusted input is the path in an agent's trailer: bounded as today (posix-relative, no `..`, no leading `-`, no glob or pathspec characters, tracked at the tip) and to the L10 charset and passed as one argv element, no shell. A CI proof trusts host check runs on a sha; a slice that edits a CI file to pass its own check is caught by the A3 line, not by experiment.
  Verdict: stands — the fallback meets line 8's evidence (a verdict, not exit 5) and leaves skills/pilot-slices alone, which the queued Cheaper crew ticket itm_02c15e7e4532 also edits

## 7. Out of scope

Suite-wide fail-fast and a pre-push hook (#251's own); the Stop-hook loop (L12); dispatching CI from integrate (L4); a shell for the Proof command (L10); any change to `TEST_GLOB` (L3).

## 8. Slices

Width 3; longest stem 4. Six slices: the ticket was sized at 4; the stem is serial on `fix-proof.mjs`, S5 and S6 share nothing with it.

| Slice | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- |
| S1 A vitest-style test proves a fix under the configured runner | 1, 2 | `scripts/fix-proof.mjs`, `scripts/test/fix-proof-runner.test.mjs` (new), `docs/OPERATING.md`, `docs/adr/NNNN-gate-tooling.md` (new), `scripts/gate.mjs` (ceiling line) | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S1](slices/S1.md) |
| S2 A fix that edits its failing test lands with a review naming it | 3 | `scripts/fix-proof.mjs`, `scripts/integrate.mjs`, `scripts/test/fix-proof-edited.test.mjs` (new), `scripts/gate.mjs` (ceiling line) | S1 (fix-proof.mjs) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S2](slices/S2.md) |
| S3 A ceiling red or a CI-only red takes its fix | 4, 9 | `scripts/fix-proof.mjs`, `scripts/integrate.mjs`, `scripts/test/fix-proof-suite-ci.test.mjs` (new), `scripts/gate.mjs` (ceiling line) | S2 (fix-proof.mjs, integrate.mjs) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S3](slices/S3.md) |
| S4 Refusals name what is accepted; a conflict names its files | 5, 7 | `scripts/fix-proof.mjs`, `scripts/integrate.mjs`, `scripts/test/integrate-fix.test.mjs`, `scripts/test/integrate-checks.test.mjs`, `agents/pilot-implementer.md`, `agents/pilot-co-pilot.md`, `skills/pilot-ci/SKILL.md`, `scripts/gate.mjs` (ceiling line) | S3 (fix-proof.mjs, integrate.mjs) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S4](slices/S4.md) |
| S5 CI reports a retired word before the suite runs | 6 | `.github/workflows/gate.yml`, `scripts/test/gate-workflow.test.mjs` | – | `pilot:typescript-reviewer` | [S5](slices/S5.md) |
| S6 `pilot checks --leg` answers where no such job runs | 8 | `scripts/checks.mjs`, `scripts/test/checks.test.mjs`, `scripts/test/checks-cli.test.mjs` | – | `pilot:typescript-reviewer` | [S6](slices/S6.md) |

Walking skeleton: S1, the first proof that runs a command the repository names, end to end through `integrate`.

red team: (1) `integrate.mjs` is 787 of 800 lines: S2-S4 together may add at most 12 net; S4 moves the no-claim text (:532) into `ACCEPTED`, and each slice's Done names the bar. (2) S3's CI proof reads the slice tip, but integrate merges by branch name when no lines are recorded (:557): a push between read and merge would land an unproved sha, so S3 merges the sha it proved. (3) S3's suite merge run: `provenRun` reuse and `test:changed` would skip the census holding a ceiling red (L5): S3 forces full. (4) A configured fixture `npx vitest` would not start on Windows without a shell (L10): every fixture runner is `node <file>`, so the tests hold on 3 OSes. (5) Parallel slices re-pinning `SPAWN_CEILING` collide: only the serial stem adds spawning tests; S5 edits a pin, S6 uses a stub host. (6) `gate-workflow.test.mjs:229` pins the step-level `if`s; S5's new step has none, so that pin stands.

## 9. Acceptance evidence

1. In a scratch repository with `pilot.fixproof "node runner.mjs {file}"` and a red stub host, `pilot integrate` takes a fix proved under that runner and refuses it with the config unset (spec 1, 2).
2. The same repository takes an edited-test fix with a review naming the file and refuses it without (3).
3. A `Fixes: <check>: suite` slice on a suite-red tip integrates; a `ci` slice integrates only with its check passed on the slice tip (4, 9).
4. f798732 replayed in a throwaway tree: the test command exits non-zero with `spawns over` (9).
5. Every refusal read in 1-3 lists the four forms; a conflicting slice's line names both files (5, 7).
6. The feature PR's CI log shows `Vocabulary guard` before `Test suite` (6).
7. `pilot checks <sha> --leg ubuntu-latest` against a stub with self-hosted job names prints a plain red or green line (8).

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 1, 2 |
| S2 | planned | – | – | – | S1 | 3 |
| S3 | planned | – | – | – | S2 | 4, 9 |
| S4 | planned | – | – | – | S3 | 5, 7 |
| S5 | planned | – | – | – | – | 6 |
| S6 | planned | – | – | – | – | 8 |
| gate-tooling | planned | feat/gate-tooling | – | – | S1-S6 | 1-9 |
