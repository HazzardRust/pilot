## Overview

- **What changes**: A new command, `pilot evidence`, measures diff coverage and diff mutation for a feature before its final design review starts. It works in its own scratch worktree. The review's full report is kept on the deck and as `principles.md`. Each finding names who found it and whether it was fixed, and the record says whether the review ran.
- **Why**: Mutation and coverage almost never returned a result (127 friction rows). The report was kept nowhere, and an empty findings list looked the same as a review that never ran.
- **What you'll notice**: The review's tools table shows a coverage percentage and a mutant score. Each run folder gains `principles.md`. A clean close is refused while a kept finding is unresolved.
- **Can it be undone**: Two-way door. Old string findings stay readable.

## 1. Problem

Ticket itm_46013fec464a, from the user: "have a bit of a research, what is and isn't working? lets have a bit of a review of the fundamentalist." The research found two gaps. The fundamentalist's deterministic evidence mostly does not run: mutation and diff coverage say "not run" across dozens of runs. And what the pass does produce is not kept: the report is saved nowhere, findings do not say who found them or whether a kept one was fixed, and an empty findings list cannot be told from a pass that never ran.

## 2. Spec

Grilling depth: none (L1). Lines 1, 2, 5 and 6 carry open user questions (A4-A6); their defaults are written here.

| # | Behaviour | Evidence and bar |
| --- | --- | --- |
| 1 | `pilot evidence --dir <feat> --base <ref> --out <file>` scores diff mutants: at most one per covered changed logic line, capped at 40 (*assumed* A4), each run against the test files that covered that line. | Run on the idle-listen diff (`106304ba^1..106304ba^2`, where Stryker timed out on 3225 mutants): the output holds `Diff mutation: <k> killed of <m> mutants` with m ≥ 1, and each survivor at `file:line original → mutant`; mutation phase ≤ 10 min. Before: 87 friction rows "not run". |
| 2 | The same run reports `Diff coverage: <n>% (<c> of <t> changed lines)` for the changed JS lines, using the selected tests (*assumed* A5). | Same diff, total run ≤ 30 min, and a figure is printed even when a selected test file is red. Before: 73 friction rows "not run". |
| 3 | The fundamentalist's full report is kept with the run: on the deck's record and as `docs/design/<slug>/principles.md`, committed with run.json. | After a run, `git show <feat>:docs/design/<slug>/principles.md` prints the report the fundamentalist sent (≥ 1 line of its tools table). Before: 0 files, 0 of 1,594 deck items. |
| 4 | Each findings line names its source: `fundamentalist`, `qa`, `security`, `reviewer` or `user` (*assumed* A7). | A `deck_status` findings line without `source` is refused: 1 test, 0 untagged lines accepted. Before: untagged lines (`docs/design/process-gc/run.json`, `kept: S3 sec HIGH …` mixed with fundamentalist rows). |
| 5 | A kept finding carries `fixed: <sha>` or `notFixed: <why>`, and `finished: "closing report posted"` is refused while any kept line has neither (*assumed* A6). | Test on the record's shape: 1 unresolved kept line refuses the clean finish; 0 unresolved is accepted. |
| 6 | The record says whether the principles pass ran: `principles: {ran: true, at, report}` or `{ran: false, why}`. A clean finish without it is refused. | Test: `ran: true` with 0 findings reads as "ran, none"; no `principles` refuses the clean finish (1 test each). Before: recut-decision, rune-panes and prebuilt-rune ran a pass and left findings empty. |
| 7 | A test file already red before mutation never counts as killing a mutant; it is named in the output. | Test on a fixture with 1 red test file: 0 of its kills are counted. |
| 8 | A state module (store path, home, port, env override) is never mutated: the rule is code, not prose. | Test: a changed `deck/store.mjs` line yields 0 mutants; the output says `state module, not mutated`. |

practitioner: Google's diff-based mutation testing (Petrović & Ivanković 2018, 2021) runs one mutant per covered changed line at review time and skips uncovered and arid lines. That is spec 1 and A4.
practitioner: a mutation tester first trusts a green baseline (PIT, Stryker dry run). Spec 7 is that baseline, taken per test file.
practitioner: the raw material is a real merged feature's diff, the one Stryker failed on: idle-listen at `106304ba`.
practitioner: the confirmation from outside is `git show` of the committed `principles.md`, plus a fundamentalist tools table on a real run (QA's read).

## 3. Findings

- **Why evidence fails** (127 friction rows read across `docs/design/*/run.json`; the counts are from the 2026-11 rows):

| Cause | Rows | Example |
| --- | --- | --- |
| The runner returns after the fundamentalist hands back, or a compaction loses its table | ~12 | idle-listen, stay-awake, land-batching, two-devices |
| Stryker whole-file mutants plus the command runner exceed 900 s (exit 124) | ~10 | portable-store 4322 mutants; no-main-cut "~1% covered" |
| Stryker's sandbox dry run is red: no .git, planted red fixtures, facades size bar, CJS import, PILOT_BRANCH | ~8 | debugging-workflow, never-stuck, land-batching |
| The classifier refuses `npx --yes @stryker-mutator/core` ("Undermining Oversight") | 6 | deck-view-worker, handoff-mod-reasons |
| Coverage: the `$TEST` regex refuses `node scripts/gate.mjs`, the full suite is red under load, rune LNK1104 | ~7 | tested-once, idle-listen, stay-awake |

- `agents/pilot-evidence-runner.md:75-99`: the Node coverage cell (V8 + `scripts/diff-coverage.mjs`) and the Stryker mutation cell, backgrounded with up to 10 waits of `pilot wait-for`; `:101-112` is the state-module rule.
- `agents/pilot-fundamentalist.md:129-148`: the evidence pass spawns the runner and reports "not run" if it gets no table back; Report item 3 is the tools table (`:277`).
- `scripts/diff-coverage.mjs` (137 lines): `changedLines`, `diffCoverage({cwd, v8Dir, base})`, `formatDiffCoverage`, and a CLI whose only caller is the runner's cell.
- `scripts/select-tests.mjs:133` `selectTests({cwd, since})`: the test files that reach a changed file through relative imports. This is the gate's selection, and spec 2 reuses it.
- `scripts/gate.mjs:465-541` `runGate`: a run with no `--since` takes a gate slot and runs cargo, even when test files are named. Every per-file `npm test -- <file>` would queue and build rune (L3).
- `deck/runs.mjs:273-275, 412-467`: `findings` are strings matching `^(kept|dropped): \S` (`DECIDED`). `RECORD_ORDER` (`:245`) puts `qaComment` last, and that field is never mirrored (`deck/server-tools.mjs:205`) or injected (`hooks/session-handoff.js:511`). `MAX_FINDINGS` = 40 (`deck/tools.mjs:117`); the schema is at `deck/tools.mjs:298`.
- `deck/server-tools.mjs:200-209` `mirrorRecord` writes `run.json` into the feature worktree; `scripts/integrate.mjs:60,316` `commitRecords` commits `docs/design/*/run.json`, shared with `pilot handoff`.
- `agents/pilot.md:466-488`: step 7 triage writes `kept: <id> <verdict> — <what>` lines; the co-pilot runs it as written (`agents/pilot-co-pilot.md:29`).
- Readers of string findings: tests only (`deck/test/record.test.mjs:48,288,329`, `record-report.test.mjs:44`, `report-friction.test.mjs:84`, `hooks/test/session-handoff.test.js:369`). No production code parses a line.
- Base CI: gate 46825322046 is green on all three OSes at `3719a96`. `pilot base`'s red is the cancelled duplicate 46825321891. Not a pre-existing failure.
- Overlap with itm_11868dab18f7 (api-design-skill, PR #185): its S2 and S3 own `agents/pilot-fundamentalist.md` (the API walk, report items 1 and 4, principle 5, `description`) and `README.md`. Only S3 here shares that file: the evidence-pass section and report item 3, which sits next to its item 4. Expect one small hunk at landing. It does not touch the runner (its S2 and S3 prohibit that).

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Evidence run | `runEvidence({dir, base, out, budgets}) → Evidence`; `formatEvidence(Evidence) → string`; CLI `pilot evidence` | throwaway worktree, install, selection, per-file coverage, mutation loop, cleanup | local-substitutable (git, node, fs in a temp repo) |
| Line mutant | `lineMutant(text) → {col, from, to} \| null` | the operator table | in-process |
| Diff coverage | `diffCoverage({cwd, v8Dirs, base}) → {covered, total, files[{file, lines[{n, coveredBy[]}]}]}` | per-test-file attribution; the CLI is deleted (S3) | in-process (fs) |
| Run record | `recordFields(call)`, `nextRecord(prev, given)` (finish check), `MAX_REPORT_CHARS` | findings objects, `principles`, the clean-finish refusal | in-process |
| Record mirror | `mirrorRecord(record, repo)`, `commitRecords(cwd)` | `principles.md` beside `run.json` | local-substitutable (fs, git) |
| Gate selection | `runGate(args)`: named test files are a selected run | slot and cargo skip for named files | local-substitutable |

Deletion test: `scripts/diff-coverage.mjs`'s CLI dies with the runner's Node cell, so it is deleted. The runner's Node coverage and mutation cells are deleted and their row reads `pilot evidence`. The state-module prose moves into `evidence.mjs` and stays in the runner for other stacks only. Nothing is folded beyond these, so there is no fold slice.

## 4. Ubiquitous language

- **Evidence run**: one `pilot evidence` call over a feature diff, giving one coverage and one mutation result. _Avoid_: evidence runner (the Haiku agent, which keeps the other checks).
- **Covered changed line**: an added logic line of a .js/.mjs/.cjs file that some selected test file's process ran.
- **Baseline-red file**: a selected test file that fails on the unmutated tree; it kills nothing.
- **Principles record**: the record's `principles` field: ran (with `at` and the report) or did not run (with why).
- **Finding line**: one `findings` entry `{source, decision, what, fixed | notFixed}`.

## 5. Locked decisions

- **L1** Grilling depth: none, by the user through the pilot. Process record.
- **L2** Coverage and mutation for Node are one deterministic plugin command, `pilot evidence`. It fetches nothing, writes its result to `--out`, and works in a detached throwaway worktree it creates, installs (`npm ci --ignore-scripts`, scratch HOME) and removes. It never writes in another agent's tree. Rejected: tuning Stryker, which still meets the classifier, the sandbox and the 900 s cap.
- **L3** Tests run through the project's own `npm test -- <file>`, one selected file per process with its own `NODE_V8_COVERAGE` dir, up to 4 at a time. Its exit gives the baseline, and its dir gives attribution including grandchild processes. The gate treats named test files as a selected run: no slot and no cargo. Rejected: a bare `node --test`, which loses the gate's env (PILOT_BRANCH, 399 reds in landed-pr-closed); and a command string from an agent, which needs the `$TEST` regex that refused real repos.
- **L4** A mutant is checked with `node --check` first; one that fails is `unviable` and is not counted. A survivor is a mutant every covering green file passed; a timeout (60 s) is counted apart.
- **L5** `findings` become objects `{source, decision: kept|dropped, what, fixed?, notFixed?}`. `principles` is `{ran: true, at: <sha>, report}` or `{ran: false, why}`. The report text (≤ 20,000 chars) is stored last in the record, like `qaComment`: it is never in run.json or session start, and is mirrored to `principles.md`, which `commitRecords` commits. ADR 0242 records L2-L5.
- **L6** Other stacks, and complexity, duplication, dead code and dependency shape, stay with `pilot-evidence-runner` unchanged. Only its Node coverage and mutation cells go.

## 6. Assumed decisions

- **A1** Who runs it: the pilot or co-pilot runs `pilot evidence` at step 7 before spawning the fundamentalist (backgrounded, waited with `pilot wait-for` on its `evidence: done` line). The brief hands over the `--out` path. Trade: the fundamentalist starts up to 30 min later, though QA starts unchanged. Rejected: the fundamentalist runs it concurrently, which keeps the race behind ~12 rows.
  Verdict: stands — the yellow lane has room for a 30 min wait and it removes the hand-back race
- **A2** Mutation engine: in-house per-line operators (`===`/`!==`, `<`/`<=`, `>`/`>=`, `&&`/`||`, `true`/`false`, negating an `if (…)`), with no dependency. Trade: fewer operators than Stryker, and token-level rather than AST. Rejected: Stryker with line ranges, which still uses npx and the command runner.
  Verdict: stands — no fetched dependency, which is the user's recorded preference and what the classifier allows
- **A3** Legacy string findings: still read, refused on write. Trade: a session on the old prose gets one refusal after the update. Rejected: accepting both forms, which keeps untagged lines.
  Verdict: stands — the one live run (itm_11868dab18f7) lands before this does
- **A4** Spec 1 is sampled: one mutant per covered changed line, cap 40, spread over files in diff order. Trade: a large diff leaves lines untested, and the output names the count left. Rejected: exhaustive, which is the 900 s failure. Open with the user: itm_10a0ba1ec49e.
  Verdict: stands — itm_10a0ba1ec49e closed by the deck as assumed after 20 min, not answered by the user
- **A5** Spec 2 uses the selected tests, not the full suite. Trade: a line reached only by an unselected test reads uncovered. Rejected: the full suite, red under load and 35 min. Open: itm_7189af408810.
  Verdict: stands — itm_7189af408810 closed by the deck as assumed after 20 min, not answered by the user
- **A6** Spec 5 and 6 refuse at the clean finish (`closing report posted`), not at every write. An abandoned finish is not checked. Trade: a pilot must resolve every kept line before closing. Rejected: record only, which leaves "empty by omission" possible. Open: itm_34e7171e6a61.
  Verdict: stands — itm_34e7171e6a61 closed by the deck as assumed after 20 min, not answered by the user
- **A7** The `source` set is `fundamentalist | qa | security | reviewer | user`. `user` is added because a user find reaches findings through QA. Trade: one more value. Rejected: the four in the draft.
  Verdict: stands
- **A8** Budgets: coverage phase 20 min, mutation phase 10 min, 60 s per mutant; past a budget the output says how many were left. Trade: a slow suite scores fewer mutants.
  Verdict: stands

## 7. Out of scope

What the fundamentalist judges (itm_11868dab18f7). Other stacks' coverage and mutation. The other four runner checks. Migrating old run.json findings. The cancelled-run-as-red in `pilot base`, which is recorded as friction.

## 8. Slices

Width 3; longest stem 3

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | `pilot evidence` prints diff coverage for a real feature | 2 | `scripts/evidence.mjs` (new), `bin/pilot.mjs`, `scripts/diff-coverage.mjs`, `scripts/gate.mjs`, `scripts/test/evidence.test.mjs` (new), `scripts/test/diff-coverage.test.mjs`, `scripts/test/gate-named-files.test.mjs` (new), `docs/adr/0242-fundamentalist-evidence.md` (new) | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S1](slices/S1.md) |
| S2 | The same run scores diff mutants | 1, 7, 8 | `scripts/mutants.mjs` (new), `scripts/evidence.mjs`, `scripts/test/mutants.test.mjs` (new), `scripts/test/evidence-mutation.test.mjs` (new) | S1 (`scripts/evidence.mjs`) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S2](slices/S2.md) |
| S3 | Step 7 runs the evidence before the fundamentalist | 1, 2 | `agents/pilot.md`, `agents/pilot-fundamentalist.md`, `agents/pilot-evidence-runner.md`, `scripts/diff-coverage.mjs`, `scripts/test/diff-coverage.test.mjs`, `scripts/test/pilot-agents.test.mjs` | S1 (`pilot evidence`, `scripts/diff-coverage.mjs`) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S3](slices/S3.md) |
| S4 | The record says who found what, whether it was fixed, and whether the pass ran | 4, 5, 6 | `deck/runs.mjs`, `deck/tools.mjs`, `deck/server-tools.mjs`, `hooks/session-handoff.js`, `deck/test/record.test.mjs`, `deck/test/record-report.test.mjs`, `deck/test/report-friction.test.mjs`, `hooks/test/session-handoff.test.js`, `deck/test/record-principles.test.mjs` (new) | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S4](slices/S4.md) |
| S5 | The report is saved as principles.md and the crew writes the new record | 3, 4, 5, 6 | `deck/server-tools.mjs`, `scripts/integrate.mjs`, `agents/pilot.md`, `agents/pilot-co-pilot.md`, `deck/test/principles-mirror.test.mjs` (new), `scripts/test/integrate-records.test.mjs` (new), `scripts/test/record-prose.test.mjs` (new) | S4 (`principles` field, `deck/server-tools.mjs`), S3 (`agents/pilot.md`) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S5](slices/S5.md) |

S1 is the walking skeleton: one CLI, a real throwaway worktree, a real install, the gate and V8, printing one figure. S2, S3 and S4 run side by side.

red team: S1's first behaviour against `gate.mjs:479,497`: `npm test -- <file>` took a slot and ran cargo per file. I moved the gate change into S1 (L3).
red team: one shared V8 dir cannot attribute lines to a test file, because grandchild processes (`node bin/pilot.mjs` in fixtures) lack the test's URL. S1 now uses a dir per test file, which also yields the baseline (spec 7).
red team: a syntax-breaking mutant fails the gate's syntax check and would count as killed. Added L4 (`node --check`) to S2.
red team: the runner reads the installed plugin (no-main-cut friction). S1 and S2 verify with the worktree's own `node bin/pilot.mjs evidence`, not the installed `pilot`.
red team: `nextRecord` throws for the clean-finish refusal, but today only `recordFields` throws `RunRefusal`. S4 must show the refusal reaching `deck_status` as a refused call, not a daemon error (S4 behaviour 3 runs through the tool).
red team: S3 and S5 both edit `agents/pilot.md` step 7, so S5 comes after S3. S1 and S3 both own `scripts/diff-coverage.mjs`, so S3 comes after S1.

## 9. Acceptance evidence

1. `node bin/pilot.mjs evidence --dir <tree at 106304ba^2> --base 106304ba^1 --out <f>` ends with `evidence: done`. It shows a `Diff coverage:` line and a `Diff mutation:` line with m ≥ 1, survivors at file:line, baseline-red files named, and no state-module mutant.
2. On the next piloted run, the fundamentalist's tools table quotes those two lines instead of "not run".
3. That run's `docs/design/<slug>/principles.md` holds the report on `feat/<slug>`.
4. Its run.json findings each carry `source`, and each kept line carries `fixed` or `notFixed`. A `principles` field is present. A clean finish attempted with an unresolved kept line is refused (test output).

## 10. Status table

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | slice/fundamentalist-evidence-s1 | – | – | – | 2 |
| S2 | planned | slice/fundamentalist-evidence-s2 | – | – | S1 | 1, 7, 8 |
| S3 | planned | slice/fundamentalist-evidence-s3 | – | – | S1 | 1, 2 |
| S4 | planned | slice/fundamentalist-evidence-s4 | – | – | – | 4, 5, 6 |
| S5 | planned | slice/fundamentalist-evidence-s5 | – | – | S4, S3 | 3, 4, 5, 6 |
| fundamentalist-evidence | planned | feat/fundamentalist-evidence | – | – | S1-S5 | 1-8 |
