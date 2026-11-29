# No main-cut leftovers: dead code out, and the run lifecycle gaps closed

Feature `no-main-cut` · ticket `itm_d3744f4b33c5` · base `hazzardrust-pilot` at `58457502` · follows ADR 0231's Consequences

## Overview

- **What changes**: The code for runs cut from main goes: the old feature-line reader, the merge setting and `pilot restack`. Four gaps close: no PR attempt after a landing, prune names every tree, evidence checks get their branch name, helpers wait out their own test runs.
- **Why**: The last run left 6 trees after prune, got no coverage figures (399 of 3161 failures), logged "No commits between", and was forced to hand back 8 times.
- **What you'll notice**: `pilot restack` is gone. No "feature PR not updated" notice after a landing. Prune prints a line per tree. The review shows coverage and a mutant count.
- **Can it be undone**: Yes, by reverting the feature PR. No stored record is rewritten.

## 1. Problem

Run landed-pr-closed (ADR 0231) made the release PR main's only path. It left the code that served main-cut runs (ADR 0231 Consequences), and it hit four lifecycle gaps. The user said Yes to one ticket for all six jobs.

## 2. Spec

| # | Behaviour | Evidence and bar |
| --- | --- | --- |
| 1 | The dead `feature PR:` line reader is gone: closing-report's FEATURE_LINE, humanStep, featureLineOf, METHOD_WORDS, methodAt; host's mergeMethodOf, MERGE_KEY, MERGE_METHODS; `deck/test/closing-feature-pr.test.mjs`; isShortLanding's `feature PR` arm and the stale comments. A landing's first human step comes from land's `main gets pilot:` line alone. | `git grep -nE "FEATURE_LINE\|mergeMethodOf\|MERGE_KEY\|pilot\.merge\|feature PR: (#\|none\|unknown)"` outside `docs/`: 0 hits; full suite 0 fail |
| 2 | `pilot restack` is gone (its retarget, squash rebase and merge-forward, its CLI route, help, docs and crew lines). A stored record with base `main` still reads, integrates and lands. | `pilot restack` exits as an unknown command; `land-feature-line.test.mjs` "a main-cut landing ends on the release PR line" passes; the diff removes at least 600 more lines than it adds |
| 3 | prBase never names main: a `main` record, and a `feat/<N>` record whose lower run merged, resolve to the pilot branch; a live chain stays on `feat/<N>`. (A1, A3) | `stack-base.test.mjs`: 3 of 3 cases (main record, merged lower, open lower) give pilot, pilot, `feat/<N>`; 0 calls of `remoteDefaultBranch` from prBase |
| 4 | A status write after a landing does not open a feature PR for a branch already in its base. practitioner: a release engineer, who trusts git's ancestry over a record field | `feature-pr.test.mjs`: `feat/<slug>` merged into the base on a scratch origin, no open PR: 0 `pr create` calls, line `no PR: feat/<slug> already on <base>`, exit 0; no "No commits between" notice |
| 5 | `pilot worktrees prune --run <slug>` removes or names every slice and fix tree of the run, the real names `feat/<slug>-s<n>` and `feat/<slug>-fix` included, untagged. practitioner: an SRE doing disk hygiene, who wants every tree accounted for | After a landing with 2 slice trees and 1 fix tree registered: `git worktree list` names 0 trees of the run that prune did not print as `removed` or `kept <state>` |
| 6 | The evidence runner's Node test commands run with the pilot branch name the suite needs, so diff coverage and diff mutation give results here. practitioner: a test engineer, who reads a mutant count, not an exit code | An evidence run on a feature branch of this repo in a detached review worktree: coverage row carries a figure, mutation row a mutant count above 0, 0 `no pilot branch name` failures |
| 7 | A crew agent never ends a turn while its own background run is live; it waits in-turn with repeated foreground `pilot wait-for --timeout 2` calls, each under 3 minutes. So its co-pilot is never left with no live child and forced to hand back, and the crew's reports reach the co-pilot. (A2) | A real short co-pilot run with one implementer in a background gate: 0 `handback-send-enforce` hand-backs before the implementer reports; its report reaches the co-pilot, not main |
| 8 | (added) Two gates that run at once on this machine (two worktrees) both finish their Rune `cargo test` step without `LNK1104 cannot open file ...rune-target\...\deck-*.exe`: the rune step holds the shared build (cheap-suite L5, kept) one gate at a time, with a bounded wait and dead-holder takeover. | A test that reproduces the collision red, then green; one real run of two concurrent rune steps, both exit 0, one printing the wait line |

## 3. Findings

- **F1** The reader is dead: land prints no `feature PR:` line (0 hits in `scripts/`); only `deck/closing-report.mjs:97-153,201` and its test read one. `MAIN_LINE` (`:91`) is live. `bin/pilot.mjs:114` "feature PR: open the draft" is live help text, so the ticket's grep bar is narrowed in spec 1.
- **F2** `restack` (`scripts/stack.mjs:50-236`, ~170 lines) is called only from `bin/pilot.mjs:52,464`; tests `restack.test.mjs` (244), `restack-squash.test.mjs` (193), `restack-user-branch.test.mjs` (152). Prose: `docs/OPERATING.md:29,31,74,76,88`, `agents/pilot.md:200`, `agents/pilot-lander.md:27-31,72,77`, `stack.mjs:153` (`pilot.merge`).
- **F3** `prBase` (`stack.mjs:41-48`) is called by restack and `scripts/feature-pr.mjs:184` on every status write. Chained runs are live: `deck/runs.mjs:269` `isWriteBase` accepts `feat/`, `agents/pilot.md:511`, ADR 0231 L4.
- **F4** `baseOf`'s main arm (`scripts/integrate.mjs:376-378`) is how a stored main record integrates and lands (`land.mjs:367` chainGuard); it stays. Lineage has no main-only path: `deck/lineage.mjs:46-47` reads `origin/<base>` for every non-pilot base, `feat/` included.
- **F5** `syncFeaturePr` lists open PRs only (`feature-pr.mjs:179`); a merged PR leaves the list empty and `writePr` creates (`:198-200`). Test fake: `fakeGh` (`scripts/test/feature-pr.test.mjs:62-77`).
- **F6** itm_01399e7fa4db (prune-run-trees, ADR 0226) missed the trees because `runTrees` (`scripts/worktrees.mjs:254-275`) claims an untagged tree by `isRunBranch` (`:335-339`: `slice/<slug>-s<n>`, `fix/<slug>-s<n>`) or `namedFor` (`:239-246`: `fix/<slug>-*`, recut, fund), never `feat/<slug>-*`; its fixtures used `slice/` names (`worktrees-run-trees.test.mjs:43-48`). `knownRuns` (`:216-232`) also reads `feat/<slug>-s1` as a run `<slug>-s1`, which the longest-slug guard would hand the tree to.
- **F7** The Node mutation cell (`agents/pilot-evidence-runner.md:77`) runs bare `node --test` through Stryker, never `gateEnv` (`scripts/gate.mjs:149-169`, which sets `PILOT_BRANCH`): a certain `no pilot branch name`. The coverage cell runs `$TEST` (`npm run test:quiet`) through the gate, so the recorded 399 failures (`docs/design/landed-pr-closed/run.json:193`) are unexplained by the table text.
- **F8** `handback-send-enforce` is not in this repository (0 hits in hooks, agents, deck, scripts, bin, rules): it is Claude Code's. Run records show it fires right after a child enters a background run and ends its turn (`docs/design/cheap-suite/run.json:210,235,345`, `land-batching/run.json:265`). The implementer holds no `TaskOutput` or `Monitor` (its `tools:` line), and `rules/orchestration.md:146` says "A test run: `run_in_background` and end the turn". The misrouted reports share this cause (`cheap-suite/run.json:224`).
- **F9** `rules/orchestration.md` is tracked here; its installed copy is `~/.claude/pilot/rules-root/.claude/rules/orchestration.md`, refreshed on install. A changed rule needs its hash in `scripts/shipped-rules.json` (`scripts/build-rules-ledger.mjs`).

**Seams** (deepening pass; no fold changes code, so no fold slice)

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| closing report steps | `stepsOf(record, gate)` | the first step from `MAIN_LINE` only; `humanStep`, `methodAt` deleted (deletion test: complexity vanishes) | in-process |
| PR base | `prBase({ host, base, name })` | the pilot and `feat/` arms; `remoteDefaultBranch` leaves it | remote but owned (host adapters: GitHub, GitLab) |
| feature PR write | `syncFeaturePr({ host, git, record })` | the already-in-base check before create | local-substitutable (scratch origin) + fake host |
| run trees | `runTrees(repo, slug, view)` | the `feat/<slug>-*` names; `knownRuns` stem rule | local-substitutable (real git in a temp repo) |
| evidence table | the runner's Node cells, read by `runnerTable` (`scripts/test/pilot-agents.test.mjs:1065`) | the branch name the suite needs | in-process (prompt text) |
| crew wait | the crew's `tools:` lines and wait rule, read by `fieldOf(agentSource(name), 'tools')` | Bash and the `pilot wait-for --timeout 2` wait for the implementer and the evidence runner | in-process (prompt text) |

## 4. Ubiquitous language

- **main-cut record**: a stored run record whose `base` is `main`, written before ADR 0231; read, never written.
- **chained run**: a run whose base is another run's unlanded `feat/<N>`.
- **in-turn wait**: repeated foreground `pilot wait-for --timeout 2` calls on one's own background run, each under 3 minutes, made instead of ending the turn.
- **already in base**: `feat/<slug>`'s tip is an ancestor of the PR base on origin.

## 5. Locked decisions

- **L1** Grilling depth is forks (user, itm_da50920482d2).
- **L2** `pilot restack` is deleted whole, not trimmed: its retarget is done by the status write's prBase, its squash rebase served main PRs only, and a chain's merge-forward is a plain `git merge`. Rejected: keep a retarget-only restack (a second writer of the PR base).
- **L3** No migration (ADR 0231 L3): `RUN_BASE`, `baseOf`'s main arm and `retargetOwn` stay, so a main-cut record reads and lands. Rejected: rewrite stored records to the pilot branch.
- **L4** The merged-branch guard is git's ancestry (`merge-base --is-ancestor`), not a record field: the record can lag a landing and `finished` is set on an abandon too. Rejected: `record.finished` or `report.featurePr.state`.
- **L5** Prune claims the real names by name (`namedFor`, the strict rule), not `isRunBranch`, which ADR 0225 kept narrow so `pilot branches prune` deletes no remote `feat/<slug>-s<n>`. Rejected: widen `isRunBranch`.
- **L6** This run's ADR is `docs/adr/NNNN-no-main-cut.md` (ADR NNNN), numbered at landing; it amends ADR 0231's Consequences and ADR 0226.

## 6. Assumed decisions

- **A1** Keep chained runs: prBase keeps its pilot and `feat/` arms (ticket job 2 named the `feat/` arm). Rejected: drop chains (prBase, baseOf, chainGuard, isWriteBase). Posted itm_524fe8e1dad2; the user answered "Keep chained runs".
  Verdict: stands — user's answer
- **A2** Job 6 is met on the crew side, since the hook is Claude Code's: crew agents wait in-turn with repeated foreground `pilot wait-for --timeout 2` calls, each under 3 minutes, and `rules/orchestration.md:146` says so for subagents. Tradeoff: a waiting agent holds its context open through a 10+ minute gate, one call per ~2 minutes. Rejected: the co-pilot re-waits after an enforce notice (ignores a harness instruction). Posted itm_7618b1cae722; the user answered "Crew waits in-turn". Verdict: stands; mechanism reworded in the fix round (TaskOutput absent in Claude Code 2.1.332), assumed pending itm_2443f300c74d.
  Verdict: stands — user's answer
- **A3** prBase maps a `main` record, and a `feat/<N>` whose lower run merged, to the pilot branch; an old main-cut PR still open moves to the pilot branch at its next status write. Rejected: keep the main arm for stored records. Posted itm_2b408f8d80e2; the user answered "Map main to the pilot branch".
  Verdict: stands — user chose Map main to the pilot branch

## 7. Out of scope

- `afterGreen`, `featMoved`, the `legacy` flag and `land-adr.mjs` (`land.mjs:267-303`): they serve `feat/` bases as well as `main`.
- `retargetOwn` (`land.mjs:338-355`): a main-cut record's open PR still needs it at landing (L3).
- Changing when Claude Code's `handback-send-enforce` fires (F8).
- The architect's prompt pin (`measure-prompt.test.mjs:267`): no slice edits `agents/pilot-architect.md`.

## 8. Slices

Width 6; longest stem 2

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | The closing report reads land's main line only | 1 | `deck/closing-report.mjs`, `deck/host.mjs`, `deck/store-items.mjs`, `deck/test/closing-feature-pr.test.mjs` (deleted), `deck/test/closing-main-pr.test.mjs` | – | `pilot:typescript-reviewer` | [S1](slices/S1.md) |
| S2 | `pilot restack` is gone | 2 | `scripts/stack.mjs`, `bin/pilot.mjs`, `scripts/test/restack.test.mjs`, `scripts/test/restack-squash.test.mjs`, `scripts/test/restack-user-branch.test.mjs` (all deleted), `docs/OPERATING.md`, `agents/pilot.md`, `agents/pilot-lander.md`, `docs/adr/NNNN-no-main-cut.md` (new), `docs/adr/README.md` | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S2](slices/S2.md) |
| S3 | prBase never names main | 3 | `scripts/stack.mjs`, `scripts/test/stack-base.test.mjs` | S2 (`scripts/stack.mjs`) | `pilot:typescript-reviewer` | [S3](slices/S3.md) |
| S4 | A landed branch opens no PR | 4 | `scripts/feature-pr.mjs`, `scripts/test/feature-pr.test.mjs` | – | `pilot:typescript-reviewer` | [S4](slices/S4.md) |
| S5 | Prune names every slice and fix tree | 5 | `scripts/worktrees.mjs`, `scripts/test/worktrees-run-trees.test.mjs` | – | `pilot:typescript-reviewer` | [S5](slices/S5.md) |
| S6 | The evidence checks run with the branch name | 6 | `agents/pilot-evidence-runner.md`, `scripts/test/pilot-agents.test.mjs` | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S6](slices/S6.md) |
| S7 | Crew agents wait in-turn | 7 | `agents/pilot-implementer.md`, `rules/orchestration.md`, `scripts/shipped-rules.json`, `scripts/test/crew-wait.test.mjs` (new) | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S7](slices/S7.md) |
| S8 | Concurrent gates do not race on the shared Rune build (added) | 8 | `scripts/gate.mjs` (rune step only), `scripts/rune-target.mjs`, `scripts/test/gate-cargo.test.mjs`, `scripts/test/rune-target.test.mjs` | – | `pilot:typescript-reviewer`, `pilot:silent-failure-hunter` | [S8](slices/S8.md) |

S1 is the walking skeleton: the smallest deletion, and the one auto mode refused last run, so it proves first that a signed plan lets a deletion through.

S2 removes more than the 400-line small-diff limit (589 lines of three test files deleted whole); its hand-edited lines are about 250. Splitting it would leave a slice whose tests import deleted code. The pilot allowed the exception: whole-file deletions of tests for deleted code do not count against the limit.

red team: S3 half-builds with S2 on `stack.mjs` (prBase sits beside restack), so S3 comes after S2. S4's guard also skips a freshly pushed `feat/<slug>` with 0 commits ahead; that branch has nothing to review and `gh` would refuse it the same way, so it is meant. Without its `knownRuns` stem rule, S5's `namedFor` change would still lose the tree to a phantom `<slug>-s1` run (F6), so S5's second behaviour pins it. S6 and S7 both read crew prompts, but S7's pins go in a new test file so `pilot-agents.test.mjs` stays S6's. F7 leaves the 399 unexplained, so S6 reproduces before fixing.

## 9. Acceptance evidence

1. A closing report after a landing names the release-PR step, with no `feature PR:` line (spec 1).
2. `pilot restack` is an unknown command; an old main-cut record still lands (spec 2, 3).
3. After a landing, a `deck_status` write shows no "feature PR not updated" notice (spec 4).
4. `pilot worktrees prune --run <slug>` prints a line for each of the run's trees, and `git worktree list` shows none left unnamed (spec 5).
5. The principles review's evidence table shows a coverage figure and a mutant count (spec 6).
6. A co-pilot run with an implementer in a background gate hands back once, at its end, with the implementer's report taken (spec 7).

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | | | | – | 1 |
| S2 | planned | | | | – | 2 |
| S3 | planned | | | | S2 | 3 |
| S4 | planned | | | | – | 4 |
| S5 | planned | | | | – | 5 |
| S6 | planned | | | | – | 6 |
| S7 | planned | | | | – | 7 |
| S8 | added | `feat/no-main-cut-s8` | | | – | 8 |
| no-main-cut | planned | `feat/no-main-cut` | | | S1-S7 | 1-7 |
