# red-tip-fix: a red feature tip can take its own fix

## Overview

- **What changes**: A feature branch whose CI is red can take the one change that fixes it. That change names the failing check and one test. `pilot integrate` runs the test itself: it must fail before the merge and pass after. Every other change is still refused, and the refusal says how to land a fix. A plan also cannot reach its feature PR untested.
- **Why**: Today a red branch refuses its own fix. The only way out was a push around the gate. That happened three times in one day.
- **What you'll notice**: A red branch's refusal names the `Fixes:` line to add. A fix lands with `fixes <check>` on its line. A plan with a banned word is stopped before its PR opens.
- **Can it be undone**: Two-way door. A revert brings back the blanket refusal. Nothing stored changes shape.

## 1. Problem

A feature tip goes red on the host (a test that fails on CI, or a plan commit the vocabulary guard rejects). From then on `pilot integrate` refuses every slice with `fix the feature first` (scripts/integrate.mjs:511-523), and the fix is a slice too. The run is stuck until someone pushes past the gate by hand. The gate must stay shut to unrelated work and open to the one slice that proves it repairs the red.

## 2. Spec

| # | Behaviour | Evidence | Bar |
| --- | --- | --- | --- |
| 1 | On a red tip, `pilot integrate <slice> --trailer "Fixes: <check>: <test file>"` integrates and pushes when `<check>` is one of the tip's failed checks, `<test file>` fails at the tip and passes on the merge, and the usual gate passes. The commit keeps its Reviewed-by, Evidence and Fixes trailers. | Fixture test (scratch origin, stub host red on `gate (ubuntu-latest)`): exit 0, origin's feat moved, the line ends `fixes gate (ubuntu-latest) (<file> red at <sha7>, green on merge)` | 1 test; 3 trailers on the commit |
| 2 | On the same tip, a slice with no `Fixes:` trailer is refused, nothing merged or pushed, and the line names the red checks and how a fix is landed. | Fixture test: exact line `NOT integrated <s>: checks red at <sha7>: <names>; land its fix with --trailer "Fixes: <check>: <test file>" (a test red here, green on the merge); nothing merged or pushed` | 0 pushes, 0 merges; one test |
| 3 | The **Fix proof** is checked by experiment, never by the claim: a `Fixes:` trailer is refused, nothing merged or pushed, when its test passes at the tip, is not tracked at the tip, names a check that is not red, or when the slice changes the test file. Each refusal names which. | 4 fixture tests, one per refusal; the rule in L2-L5 here and in ADR 0244 | 4 refusals, each 0 pushes |
| 4 | *(implied)* The tip run has the tip's dependencies installed, so a test red only for a missing `node_modules` proves nothing. *practitioner: a release engineer trusts a red only from a complete environment* | Fixture test: a tip with no `node_modules` and a proof test needing it: install runs before the tip run | install called before the tip run, 1 test |
| 5 | A Gate 1 plan commit does not reach the feature PR red: the deck refuses a gate1 whose sha's tree has no green ledger row since the run base, and the architect runs `pilot test --since <remote>/<base>` (which runs the vocabulary guard) before pushing. This replaces the agreed form (the plan pushed through `pilot integrate`), which would merge the pilot branch into a chained feat, since run.json is absent at Gate 1 (L8). | Fixture test: a gate1 on a sha with no ledger row is refused naming `pilot test --since`; with a green row it posts. A design doc with a guarded word: `pilot test` exits 1 naming `vocabulary-guard.test.mjs`. *practitioner: CI maintainer — the first PR run of a plan is green* | 2 deck tests; 1 run line |
| 6 | *(implied, assumed)* Today's stuck tips have a way out: opportunity-analyst (red on `the shell rule holds everywhere`, scripts/test/agents-worktrees.test.mjs, all 3 OSes) and deck-store-speed (vocabulary guard) each meet the rule. *practitioner: the co-pilot who hit it* | QA: on a scratch clone of `feat/opportunity-analyst` at c64d44f, `node --test scripts/test/agents-worktrees.test.mjs` exits non-zero | 1 run, exit ≠ 0 |

## 3. Findings

- `scripts/integrate.mjs:511-523`: the red gate. `checksAt` on `start` (the tip before any merge); red returns `${not}: ${checkLine(said)}; fix the feature first; nothing merged or pushed`. Only when `slice && runs !== null`; local mode reads no checks.
- `scripts/integrate.mjs:444-447`: every `--trailer` is one `Key: value` line (`TRAILER`, :62); `Fixes: gate (ubuntu-latest): scripts/test/x.test.mjs` passes it. Trailers go on the commit (`commit`, :309).
- `scripts/integrate.mjs:107-133`: `assertSecurityVerdict`, `assertEvidence`, the trailer checks before any merge; the pattern this run follows.
- `scripts/integrate.mjs:554-557`: install runs after the merge on `needsInstall(cwd, start, view)`; a fresh worktree has no `node_modules`.
- `scripts/integrate.mjs:233-243`: `testCommand` never takes a command-line argument (ADR 0110), so the proof spawns `node --test <file>` by argv, no shell.
- `scripts/integrate.mjs` is 767 lines. The proof lives in a new module.
- `scripts/checks.mjs:26-41`: `checksAt` → Verdict `{ state, sha, failed[], pending[] }`; red if any run failed or was cancelled (ADR 0201 L3). Check names are job names (`gate (ubuntu-latest)`), not test names.
- `scripts/select-tests.mjs:25`: `TEST_GLOB`; `:57` `TREE_TESTS` (vocabulary guard, census) run with every selection (ADR 0191).
- `docs/adr/0201-ci-gate.md`: L4 integrate refuses red only; L11 no override path. This run amends L4 and keeps L11: no red check is ignored, the tip stays red until CI re-reads it.
- `agents/pilot-co-pilot.md:45-47`: after `checks` red, "integrate nothing more until it does". `:37` a found issue is an added slice.
- `deck/lineage.mjs` (111 lines): gate1 refusals read at the gate's sha (`assertOnPilotTip`, `assertVerdicts`); called at `deck/server-tools.mjs:324-325` with `lineageTimeout` from `deps`.
- `scripts/test-ledger.mjs:118` `reusableRun({ tree, since, home, scope, command })`: the latest green row for a tree; `ledgerHome` is null inside the suite unless `home` is passed.
- `bin/pilot.mjs:113` `pilot test [--since <ref>]` runs the selection and records a ledger row.
- `.github/workflows/gate.yml`: Gate runs on PRs to `feat/**`, `*-pilot`, `main`; a push to `feat/` runs nothing. The feature PR the deck opens at gate1 is where a red plan first shows.
- Live: opportunity-analyst c64d44f is red on all three gate jobs from one test, `the shell rule holds everywhere`.

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Fix proof (`scripts/fix-proof.mjs`, new) | `fixClaim(trailers)`, `proveAtTip({ cwd, git, claim, said, install })`, `proveOnMerge({ cwd, git, claim, start })` | the claim parse, path bounds, both runs; kept out of integrate (767 lines) | local-substitutable (git, node in a scratch repo) |
| Integrate (`scripts/integrate.mjs`) | `integrate(branch, { trailers, host, install, test })`, unchanged | calls the two proofs at its red gate and after its merge | local-substitutable |
| Checks (`scripts/checks.mjs`) | `checksAt({ host, sha })`, unchanged | — | true external behind `host.checks`, stubbed |
| Gate1 lineage (`deck/lineage.mjs`) | `assertTested(repo, sha, { base, home, timeout })`, new beside `assertVerdicts` | the ledger read for the gate's tree | local-substitutable (git, ledger file) |

Deletion test: deleting `fix-proof.mjs` puts ~80 lines of path and run checks back into integrate, past its bar: it earns its keep. `assertTested` deleted leaves the gate1 path with no test proof: it earns its keep. No fold slice.

## 4. Ubiquitous language

- **Red tip**: the feature branch head whose host Verdict is red.
- **Fix claim**: the `Fixes: <check>: <test file>` trailer; a claim alone proves nothing.
- **Proof test**: the test file a Fix claim names.
- **Fix proof**: the Proof test failing at the Red tip and passing on the merge, both run by integrate.
- **Tested plan**: a gate1 sha whose tree has a green ledger row since the run base.

## 5. Locked decisions

- **L1** Depth: forks (the user, itm_801a09bb1a03). Only questions whose paths change the deliverable are posted.
- **L2** A slice is the Red tip's fix only by Fix proof: one named test red at the tip, green on the merge (the user, itm_40bfc33af389). Rejected: the full suite red then green (any runner, ~24 min per fix); the claim alone.
- **L3** Proof test bounds, since an agent supplies a path that gets executed: posix-relative, normalised, no `..` segment, no leading `-`, matching `TEST_GLOB`, tracked at the tip (`git cat-file -e <tip>:<path>`), spawned as `node --test -- <file>` by argv with no shell, cwd the worktree. A file reviewed onto the tip is no new trust. Rejected: running the repository's test command with the file appended (shell text from argv, ADR 0110).
- **L4** `<check>` must be in the tip's `failed`. A fix of one of two red checks lands; the tip stays red for the other. Rejected: mapping checks to tests (needs job logs, a wider host read).
- **L5** The slice must not change the Proof test (`git diff --quiet <tip> MERGE_HEAD -- <file>`), else refused: a fix proves against the test as the tip has it. Rejected: allowing it with a note (a gutted test would prove anything).
- **L6** The tip run happens with the tip's dependencies: where `package.json` exists and `node_modules` does not, `install` runs first. Red team find.
- **L7** The Fixes trailer stays on the commit; the green line gains `; fixes <check> (<file> red at <sha7>, green on merge)`. Green, pending, none and unread tips are untouched (ADR 0201 L4). ADR 0201 L11 stands: no check is ignored or overridden.
- **L8** The plan gate is the gate1 post: `assertTested` refuses a gate1 whose sha's tree has no green, complete ledger row since the run base (command read from `package.json` at the sha, never the working file). The architect runs `pilot test --since <remote>/<base>` in its design worktree before pushing. Rejected: `pilot integrate --dir <feat>` as the push (reads the base from run.json, absent at Gate 1, so it would merge the pilot branch into a chained feat; integrate.mjs:364-374); a prose-only check (nothing enforces it).
- **L9** A gate1 whose sha has no test command (no `package.json`, no `pilot.test`) or whose repo is not git passes, as `checksGate` passes with no CI configured. Inside the suite with no `home`, no ledger is read and it passes (ledger rule, test-ledger L8).
- **L10** `integrate.mjs` grows by at most 30 lines; the proof is `fix-proof.mjs`.
- **L11** Nothing a Gate 1 sign-off needs lives only in a slice file.
- The run's ADR is `docs/adr/0244-red-tip-fix.md` (ADR 0244), amending ADR 0201 L4.

## 6. Assumed decisions

- **A1** A job cancelled with zero steps (no runner, rune-polish run 46972298501) stays red; out of scope; rerun on the host. Default taken. Trade: each such cancel blocks integrate until a manual rerun. Rejected: read job steps and treat a zero-step cancel as pending (one more host GET, amends ADR 0201 L3, one more slice). Posted itm_9c546a367d10; the user answered "Out of scope (default)".
  Verdict: stands — the user answered Out of scope (itm_9c546a367d10)
- **A2** Node test files only (`node --test`); a repo with another runner gets a refusal naming the rule. Default taken. Trade: Rust or vitest repos have no fix path yet. Rejected: a per-repo proof command in git config (another shell-text surface).
  Verdict: stands — a red cargo check on a Rune tip gets no fix path; the refusal names the rule
- **A3** One tip run. Default taken. Trade: a flaky test that fails by chance at the tip could license an unrelated slice, which still passes the full gate and review. Rejected: two tip runs (doubles cost for a rare case).
  Verdict: stands — the named check must also be red in CI at the tip, so one local run is not the only proof
- **A4** A failure that shows only on one host OS and passes here has no fix path; rerun or fix by hand outside this rule. Default taken. Trade: those stay stuck. Rejected: proving on the host (a scratch PR run per fix).
  Verdict: stands — the user agreed the spec with this named as not covered (itm_9e7d9b88828c)
- **A5** Spec 6 is added (implied): QA proves the rule meets today's stuck opportunity-analyst tip by one run on a scratch clone. Default taken. Trade: one QA step. Rejected: no live proof (the rule tested only on fixtures).
  Verdict: stands
- red team: S2's first behaviour walked against `deck/lineage.mjs` and the 6 test files that post a gate1: a live-ledger read would refuse them all; L9's no-home rule keeps them green, and S2's tests pass `home` through `deps`.
- red team: the first S2 design (integrate as the plan push) failed against `baseOf` on a feat with no run.json; replaced by L8.
- red team: a test red only for missing `node_modules` licensed any slice; L6.
- red team: S1 and S2 share no file and no seam: S1 integrate and agents/pilot-co-pilot.md, pilot-implementer.md; S2 deck/ and agents/pilot-architect.md. The ADR is written on the design branch, owned by neither.

## 7. Out of scope

- A1's zero-step cancel; A4's one-OS failures.
- Non-test CI steps (`check-references`, `check-provenance`) as Fix claim targets.
- Mapping a CI check to the tests it ran; host branch protection.
- Changing what `checksAt` counts as red.

## 8. Slices

Width 2; longest stem 1

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | A red tip takes its proved fix | 1, 2, 3, 4, 6 | `scripts/fix-proof.mjs` (new), `scripts/integrate.mjs`, `scripts/test/integrate-fix.test.mjs` (new), `scripts/test/integrate-checks.test.mjs`, `agents/pilot-co-pilot.md`, `agents/pilot-implementer.md` | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S1](slices/S1.md) |
| S2 | A gate1 needs its plan tested | 5 | `deck/lineage.mjs`, `deck/server-tools.mjs`, `deck/test/gate1-tested.test.mjs` (new), `agents/pilot-architect.md` | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S2](slices/S2.md) |

S1 is the walking skeleton: trailer to proof to push, through the real integrate on a scratch origin.

## 9. Acceptance evidence

1. A co-pilot on a red tip integrates a slice with no Fixes trailer: refused, the line naming the red check and the Fixes form (spec 2).
2. It integrates the fix slice with `--trailer "Fixes: <check>: <file>"`: integrated and pushed, the line saying `fixes … red at <sha7>, green on merge` (spec 1).
3. A Fixes trailer whose test already passes, is untracked, names a green check, or is edited by the slice: refused, each naming why (spec 3, 4).
4. On a scratch clone of opportunity-analyst c64d44f, its proof test is red (spec 6).
5. An architect posts a gate1 without `pilot test`: refused naming it; with a design doc carrying a guarded word, `pilot test` exits 1 naming the guard (spec 5).

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 1, 2, 3, 4, 6 |
| S2 | planned | – | – | – | – | 5 |
| red-tip-fix | planned | feat/red-tip-fix | – | – | S1, S2 | 1-6 |
