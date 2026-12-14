# code-review-overhaul: slice review on Anthropic's method

Ticket `itm_ee39d944b58c` · issue #255 · base `feat/gate-tooling` (fc8fdca9) · ADR 0286

## Overview

- **What changes**: every slice is reviewed the way Anthropic's code-review plugin works. All reviewers share one
  contract, an Opus bug finder sweeps the whole feature once beside the principles review (S15), and each
  blocking finding is checked by a fresh agent.
- **Why**: today one checklist reviewer looks at a slice for about 5 turns. Nothing filters its false findings.
- **What you'll notice**: more real defects caught and no more noise, judged on one frozen diff before and after.
  A command shows each reviewer's findings and token cost.
- **Can it be undone**: two-way door. Prompt files, one agent type and a log command change; no data moves.
  Review costs more tokens per slice.

## 1. Problem

The user wants to know how Anthropic reviews code, from primary sources, and how pilot's review differs. Pilot's
review should then be overhauled on what the comparison shows, and signed at Gate 1 before anything is built.

## 2. Spec

| # | Behaviour | Evidence and bar |
| --- | --- | --- |
| 1 | Anthropic's review is researched from primary sources. | §3 Sources: 6 rows, each with URL, what was taken, licence, billing; the ADR carries them. |
| 2 | It is compared with pilot today. | §3 Comparison: 10 rows, the pilot column anchored file:line; tokens per spawn from `~/.claude/pilot/calls`. |
| 3 | The overhaul is listed as adopt, keep and delete, with the cost of each. | §3 Overhaul: every row has a token delta per slice and an estimated line count; signed at Gate 1. |
| 4 | The signed overhaul is built, and on the frozen diff the after-run finds more real defects than the before-run, with no more false positives. | S1 commits the before table, made with today's reviewers before any review file changes; S4 commits the after table on the same diff and brief; QA judges both row by row. Bar: real defects after at least 1 more than before; false positives after no more than before (user, `itm_a8cfaf31d054`). |
| 5 | Every adopted piece runs on the Claude subscription. | Read: no adopted file names `ANTHROPIC_API_KEY`, `claude-api-key` or a GitHub workflow; `grep -rn` on the feature diff returns 0 lines. |
| 6 | Each vendored piece has its licence checked and recorded. | `THIRD-PARTY-NOTICES.md` has 2 new rows (Apache-2.0, MIT) with full text; `vendor/review.md` and `vendor/security-precedents.md` carry vetting tables; `node scripts/build-vendor-ledger.mjs --check` exits 0. |
| 7 | *added*: every reviewer agent preloads the one review contract. Today none loads `skills/code-review` (grep: 0 agents). | Test: all 10 reviewer agents (9 + bug finder) list `code-review` in `skills:`; 0 before, 10 after. |
| 8 | *added*: every reviewer reports in one table with one verdict line. Today cpp-, go- and rust-reviewer define no report format. | Test: 0 reviewer agents carry their own `## Report format`; the contract's `## Report` is the only one. |
| 9 | A finding must pass the high-signal rule, and the six false-positive kinds are never reported. | Read: the contract's `## What to flag` and `## What not to flag`; the after table has 0 rows of an excluded kind. |
| 10 | A rules finding quotes the rule it breaks, from a `CLAUDE.md` on the changed file's path or the root `REVIEW.md`. | Read: the contract's `## Rules to check`; every rules row in the after table (all of them, 0 exceptions) quotes a file and line. |
| 11 | Each CRITICAL or HIGH finding is confirmed by a fresh validator before anyone fixes it, and a refuted finding is dropped and counted (user, A1). | The slice report carries `Refuted: <n>`; at most 3 validators per slice. |
| 12 | *reworded by the user's pivot (ticket thread, 2026-12-13; replaces A2)*: a diff-only Opus bug finder reviews the whole feature once, beside the principles review, each CRITICAL or HIGH row it raises checked by a validator. | S15: `review-step.test.mjs` pins that no slice spawns it and step 7 does; S16: the after-run on a whole-feature diff has 1 `pilot:bug-finder` row; `measure-prompt` gives its prompt tokens; the token delta per feature is stated. |
| 13 | The security reviewer drops the vulnerability classes Anthropic's security review excludes. | Read: the 17 exclusions and 12 precedents are in `skills/security-precedents`; the security reviewer preloads them. |
| 14 | practitioner: Anthropic's review team. Each adopted change states its token delta per slice, measured where it can be. | Each of the 5 slices S1–S5 has 1 evidence row: `node scripts/measure-prompt.mjs` before and after, as prompt tokens per spawn. |
| 15 | *user, added*: "automatic logging in place so we can quantitatively analyse whether this was a good decision". Every review finding is recorded per row (reviewer, severity, confirmed/refuted/unverified, fixed/argued) with no manual step, and one command prints per-reviewer counts and tokens across runs, joined to the calls log, before against after the bug finder. | After S7's real review, `pilot review-stats` prints at least 1 row each for the language reviewer, the bug finder and a validator (or says 0 validators ran); runs before the bug finder show their verdicts and tokens, or a line saying their rows were not recorded. |
| 16 | *user, added*: the ticket lands a version bump. | S7: the 3 version files carry tip + 1 patch, one version in all 3; `npm test` green. |

Agreed with `main`: lines 1–3, 5 and 6 as sharpened; line 4's bar is the user's (`itm_a8cfaf31d054`). Lines 7 and 8
were added under the build-now rule; 15 and 16 are the user's (`itm_c51215c3829b`). Grilling depth is "forks" (`itm_b15fb43f2899`).

## 3. Findings

**Sources**

| Source | Taken | Licence | Billing |
| --- | --- | --- | --- |
| `github.com/anthropics/claude-plugins-official/tree/main/plugins/code-review` (`commands/code-review.md`, v1.0.1) | The pipeline: a haiku skip check, a CLAUDE.md finder, 4 parallel finders (2 Sonnet compliance, 2 Opus bug hunters), 1 validator per finding, drop anything not validated. Also the high-signal rule, the six false-positive kinds and citing a quoted rule. | Apache-2.0 | your own session |
| `anthropics/claude-code` `LICENSE.md`, `plugins/code-review` deleted in `aef1f311` | Nothing. The licence reads "All rights reserved", so no text is copied from it. | proprietary | n/a |
| `code.claude.com/docs/en/code-review*.md` (managed Code Review) | The stages Find, Verify, Rank and Post. The severities Important, Nit and Pre-existing. `REVIEW.md`, which is read from the base branch only. | n/a | **usage credits**: rejected (spec 5) |
| `code.claude.com/docs/en/code-review-local.md` (`/code-review`, `/review`) | It honours `CLAUDE.md` and the root `REVIEW.md`. At low effort it reports only its most confident findings. | built in, not on disk | session (subscription) |
| `github.com/anthropics/claude-code-security-review` (`.claude/commands/security-review.md`) | The 17 hard exclusions, the 12 precedents, a filter subtask per finding and a confidence threshold of 8 out of 10. | MIT | the Action needs an API key: Action rejected, prompt text only |
| `claude.com/blog/code-review` | Before, 16% of PRs got substantive comments; now 54% do. Fewer than 1% of findings are marked incorrect. Under 50 lines, 31% of PRs get findings. A review costs $15–25. | n/a | n/a |

Delivery audit (the user's standing rule). The plugin has no `hooks/`, no `.mcp.json`, no credentials and no network
calls, and its prompt says "Do not use web fetch". It calls `gh` and an inline-comment MCP tool, which is not taken. The
security-review repository ships a Python filter that calls the API, which is not taken either. Only prompt text is taken.

**Comparison** (pilot today; tokens are the median per spawn, Nov–Dec 2026)

| | Anthropic plugin | Pilot today |
| --- | --- | --- |
| When | one PR, on request; skips trivial or already-reviewed PRs | every slice, before integration (`agents/pilot-implementer.md:125`) |
| Reviewers | 4 parallel finders + 1 summariser | 1 language reviewer, + security or database when named (`pilot-implementer.md:125-132`) |
| Models | haiku gates, Sonnet compliance, Opus bugs | Sonnet (`agents/typescript-reviewer.md:5`) |
| Context | diff, PR title and body, path-scoped CLAUDE.md | diff, worktree, slice behaviours, evidence rows (`pilot-implementer.md:135-140`) |
| Rules checked | CLAUDE.md, each violation quoting its rule | a fixed ECC checklist; no CLAUDE.md or rules read |
| What counts | the high-signal rule: certain, not style, not dependent on input | CRITICAL to LOW, including style (`typescript-reviewer.md:107-111`) |
| False-positive filter | 6 named kinds + a validator per finding | none; the implementer judges alone ("if it is not, say why", `pilot-implementer.md:134`) |
| Output | inline comments with full-sha links | table + `Verdict:` (5 agents), none in cpp, go, rust; `Reviewed-by:` trailer (`scripts/trailers.mjs:44`) |
| Whole-change review | none | the fundamentalist, once per feature (`agents/pilot-fundamentalist.md:253`) |
| Tokens | $15–25 a review (managed) | reviewer 5 calls, 95k cache read + 31k write + 3.3k out; implementer 4.5M + 130k + 27k; review is about 3% of a slice |

**Overhaul** (token deltas per slice: + is added prompt or spawn tokens, measured by S1–S5)

| Verdict | Change | Cost |
| --- | --- | --- |
| adopt | One review contract (`skills/code-review`) preloaded by every reviewer: the high-signal rule, the 6 false-positive kinds, the rules check, Spec, Report, Verify | about +1.5k prompt tokens per reviewer spawn; ~250 lines (licence text ~200 of them) |
| adopt | Each CRITICAL or HIGH finding verified by a fresh validator (A1) | about +130k cached Sonnet tokens per blocking finding, capped at 3; ~25 lines |
| adopt | A diff-only Opus bug finder, one sweep per feature at step 7 (the user's pivot; S15, replaces A2's per slice) | about +0.9M tokens per feature on S16's diff (`evidence/after-3.md`); ~70 lines |
| adopt | Security exclusions and precedents (MIT) for the security reviewer | about +2k prompt tokens per security spawn; ~120 lines |
| keep | Language checklists, the verdict vocabulary, trailers, the security hold (ADR 0103), the fundamentalist | 0 |
| keep | Review on every slice, never skipped as trivial | 0. Pilot gates every slice, so Anthropic's skip check is rejected |
| delete | The smell baseline and the two-axis process in `skills/code-review` (A3), and the 5 per-agent `## Report format` copies | about −0.9k tokens per spawn; ~−120 lines |

**Seams**

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Review contract | `skills/code-review/SKILL.md`: `## What to flag`, `## What not to flag`, `## Rules to check`, `## Spec`, `## Report`, `## Verify` | 5 duplicated report formats, the 3 missing ones, the orphaned two-axis process | in-process |
| Reviewer | `agents/<lang>-reviewer.md`, `agents/bug-finder.md`: `skills: [code-review]` + own checklist | — (it survives deletion: each checklist differs; 10 adapters) | in-process |
| Review step | the review paragraph in `pilot-implementer.md`: spawn the slice's reviewers, verify the blocking rows, report `Refuted:`; the bug finder's sweep is step 7 of `skills/pilot-concluding/SKILL.md`, once per feature (S15) | — | in-process |
| Crew roster | `deck/lane-ticket.mjs` agent set, the `tools: Agent(...)` lines in `agents/pilot.md` and `agents/pilot-co-pilot.md` | — | in-process |
| Review log | `pilot review-stats` (`scripts/review-stats.mjs`), the `Review:` trailer row grammar | — | local-substitutable (git log + calls log on disk) |
| Verdict trailer | `assertSecurityVerdict` (`scripts/trailers.mjs:44`), `Reviewed-by: <r>: <verdict>` | unchanged | local-substitutable |

The validator is not a seam of its own. It would be a pass-through over the reviewer, so it is the reviewer
type with the contract's `## Verify` brief.

## 4. Ubiquitous language

- **Review contract**: `skills/code-review`, the one text every reviewer preloads.
- **High-signal rule**: report only what is certainly wrong, whatever the input, or a quoted rule broken.
- **Validator**: a fresh child of the reviewer's own type that confirms or refutes one blocking row.
- **Bug finder**: `pilot:bug-finder`, the diff-only Opus reviewer.
- **Review row**: one `Review:` trailer line, one finding with its reviewer, severity, verification and action.
- **Frozen diff**: `git diff 7e41a7f7...6ee8dfdf` (thread-transfer S2), the before and after run's input.

## 5. Locked decisions

- **L1** One review contract, `skills/code-review`, preloaded through `skills:` frontmatter (as `pilot-fundamentalist.md:6` does). Rejected: pasting it into 10 agents, which makes 10 copies that drift.
- **L2** The contract is adapted from the claude-plugins-official command (Apache-2.0) and moves from `vendor/methodology.md` to its own fragment, `vendor/review.md`. A provenance header names one upstream (`scripts/check-provenance.mjs:165`). Rejected: a mixed header, which the check refuses.
- **L3** The verdict vocabulary (BLOCK, WARN, APPROVE) and `Reviewed-by:` stay as they are, because `scripts/trailers.mjs:44` and `scripts/fix-proof.mjs:141` parse them. Rejected: Anthropic's Important, Nit and Pre-existing as verdicts. Pre-existing becomes a severity that never counts toward the verdict.
- **L4** Everything runs as Claude Code subagents on the subscription. Rejected: managed Code Review (usage credits) and the security-review Action (API key).
- **L5** Rules come from the `CLAUDE.md` files on the path of each changed file, plus the root `REVIEW.md` read from the base. Rejected: a fixed list. A repository set up for `/code-review` works unchanged.
- **L6** The success bar is the user's: more real defects, no more false positives, and cost may rise (`itm_a8cfaf31d054`).
- **L7** The before-run uses today's reviewer prompts, run by S1's implementer before it changes any review file; the after-run is S4's. Rejected: the pilot or the architect spawning a toolbox reviewer.
- **L8** The run's ADR is `docs/adr/0286-code-review-overhaul.md` and carries the Sources and Comparison tables (spec 1, 2).
- **L9** QA environment (`itm_9f7d1d6a0341`): this Windows machine, the plugin run from the feature branch, the review run as Claude Code subagents on the subscription against the frozen diff, before and after; no hosted service, API key or database; other OSes by CI only.

## 6. Assumed decisions

- **A1** *decided by the user* (`itm_094137763351`, "Blocking only, Sonnet (default)"). CRITICAL and HIGH findings only, each checked by a Sonnet validator of the reviewer's type, at most 3 per slice. `rules/orchestration.md` gains "plus one validator per blocking finding". Trades away: MEDIUM and LOW noise goes unverified. Rejected: every finding on Opus (about 3× the cost).
  Verdict: stands — the user's own answer on itm_094137763351
- **A2** *decided by the user* (`itm_c51215c3829b`, "Add Opus bug-finder per slice"; supersedes `itm_bb49b7c6d003`). `pilot:bug-finder` reviews every slice, and `orchestration.md` reads "one language reviewer plus one bug finder per slice". Trades away: about +150–300k Opus tokens per slice. Rejected: keeping one reviewer, which only filters and likely fails L6.
  Verdict: stands — the user's own answer on itm_c51215c3829b
  Overturned by the user's pivot (ticket thread on itm_2093ddeeebe3, 2026-12-13, typed, not a default): one bug finder sweep per feature at step 7, with its validators; built as S15.
- **A3** The 12-smell baseline is deleted from the contract. Default: delete it, because Anthropic excludes general code quality and the fundamentalist owns principles. Trades away: smell findings on each slice. Rejected: keeping it. Not a fork: posted, then withdrawn under "forks" (`itm_ece5dd89480e`).
  Verdict: stands — the user's bar is real defects, not smells, and the fundamentalist still reviews principles on the whole feature; no queued ticket depends on the smell baseline
- **A4** The security exclusions ship as their own preloaded skill, `skills/security-precedents`. Its upstream is MIT, so it gets a header of its own. Trades away: one more skill file. Rejected: folding them into the contract, which would need a mixed header.
  Verdict: stands — the provenance check allows one upstream per header, and no other run touches skills/security-precedents
- **A5** Review rows are kept as `Review:` trailer lines on the slice commit. `Review` is added to `RECORDED_KEYS` (`scripts/trailers.mjs:16`) and flows through `deck_status` trailers and `pilot integrate` the way `Reviewed-by:` does. Each row carries the spawned agent's id. A reviewer with no findings still writes one row, with severity `none`. `pilot review-stats` reads `git log` and joins `~/.claude/pilot/calls` on `agentId`. A call row carries no slice key: its `branch` is the session's, always `main`. Runs from before this one join only by reviewer type and month, and the output says so. Trades away: rows live only in git history, and the trailer cap of 24 per slice (`trailers.mjs:20`) limits how many are kept. Past the cap, the count goes in one row. Rejected: the run record's `findings` field, which lives in the deck store and is not in git on every machine.
  Verdict: stands — rows in git reach every machine, which the user's two-device setup needs; the by-type-and-month limit on older runs is stated in the output
  Overturned (itm_f424f19bcf43, deck timer default, not a press): one Review: row per reviewer spawn with its counts; no none row. The row is `Review: <reviewer> <agentId> <C>/<H>/<M>/<L>/<P> <confirmed> <refuted> <fixed> <argued>`, built as S13.
- **A6** The version bump is a patch: tip + 1 patch, through `npm run bump`, read from the tip at build time. Evidence: the last two landings bumped patch for feature work (`fdd862ee` "S2 version 0.9.19", `1375d7fe` 0.9.18). Trades away: a minor bump would better signal a new agent type. Rejected: a pinned number, because a run that lands first may bump too.
  Verdict: stands — fdd862ee and 1375d7fe were patch bumps for feature work (checked in git); reading the tip at build time survives leaner-runs or gate-tooling landing first
- **A7** *assumed* (`itm_234ea3c15a23`, closed on the deck timer default "Keep as built", not a press). S6 departs from A5 on the dropped-row count: blocking `Review:` rows are kept in git, and the count of rows dropped past the trailer cap is in the slice report only, not one trailer row. Trades away: the past-cap count is not in git. Gate 2 lists it.
  Fallen away: A5's overturn (itm_f424f19bcf43) writes one row per spawn, so no slice reaches the trailer cap and there is no dropped-row count.
- **A8** *assumed* (`main`, 2026-12-13, build-now rule; QA-4). The first frozen diff holds no real defect (QA: 0 real before, 0 after; false positives 3 to 2), so spec 4 gains a second before/after pair on a past slice diff with a known defect, built as added slice S11 under the rails in `slices/S11.md`. The first result stands as recorded. Moves neither L6 nor the bar. Trades away: about 0.5M subscription tokens and one slice.
- **A9** *assumed* (co-pilot, 2026-12-14). "Its validators" in the pivot are the bug finder's: validators on a slice reviewer's CRITICAL and HIGH rows stay per slice, so spec 11 and A1 hold unchanged. Trades away: per-slice validator tokens stay (~225k Sonnet per blocking row, at most 3). Gate 2 lists it.
- **A10** *assumed* (co-pilot, 2026-12-14). The sweep has no slice commit, so its `Review:` rows ride QA's `fix(<slug>): feature review` commit on `feat/<slug>`, empty when nothing is kept; `pilot review-stats` reads it unchanged (it skips only run-record and base-merge commits). Trades away: those rows are written by QA from the pilot's message, not passed through `trailerRefusal` by `pilot integrate`; `pilot review-stats` flips to its after era at the first slice carrying a `pilot:bug-finder` row or verdict, this feature's S6 (`eb76106a`), so the slices integrated from it on (S6, S7, S11–S16) count as after, and its before/after split no longer isolates the sweep (the sweep's own rows are its evidence); the sweep's validators are `pilot:bug-finder` children, so Opus, not Sonnet. Gate 2 lists it.

## 7. Out of scope

- Managed Code Review, GitHub inline comments, `gh pr comment` and the `--comment` mode.
- The fundamentalist, QA, `compliance-review` and `design-review`.
- Which model a security-only slice runs on (#250, leaner-runs). That run edits `agents/pilot-implementer.md`,
  `rules/orchestration.md` and `scripts/shipped-rules.json` (1 line each), the same files as S3 and S4. Whichever
  lands second merges the other.
- Anthropic's skip check for trivial changes, and its PR summariser.
- The Rune deck pin (`deck/rune/release.json`) that follows a bump: a separate `chore(rune)` after landing.

## 8. Slices

Width 2; longest stem 6

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | The TypeScript reviewer reviews by the contract | 1, 2, 4, 5, 6, 7, 9, 10, 14 | `skills/code-review/SKILL.md`, `vendor/review.md` (new), `vendor/methodology.md`, `THIRD-PARTY-NOTICES.md`, `VENDOR.md`, `agents/typescript-reviewer.md`, `vendor/toolbox.md`, `scripts/test/methodology-skills.test.mjs`, `scripts/test/review-contract.test.mjs` (new), `docs/adr/0286-code-review-overhaul.md` (new), `docs/design/code-review-overhaul/evidence/before.md` (new) | – | typescript, security | [S1](slices/S1.md) |
| S2 | Every language reviewer reports by the contract | 7, 8, 9, 14 | `agents/{cpp,database,go,python,react,rust,security}-reviewer.md`, `agents/silent-failure-hunter.md`, `vendor/toolbox.md`, `scripts/test/review-contract.test.mjs` | S1 (contract, `vendor/toolbox.md`, `review-contract.test.mjs`) | typescript, security | [S2](slices/S2.md) |
| S3 | A blocking finding is verified before it is fixed | 11, 14 | `agents/pilot-implementer.md`, `rules/orchestration.md`, `scripts/shipped-rules.json`, `scripts/test/review-step.test.mjs` (new) | S1 (contract `## Verify`) | typescript, security | [S3](slices/S3.md) |
| S5 | The security reviewer drops Anthropic's excluded classes | 6, 13, 14 | `skills/security-precedents/SKILL.md` (new), `vendor/security-precedents.md` (new), `THIRD-PARTY-NOTICES.md`, `VENDOR.md`, `agents/security-reviewer.md`, `scripts/test/review-contract.test.mjs` | S1 (`THIRD-PARTY-NOTICES.md`, `VENDOR.md`), S2 (`agents/security-reviewer.md`) | typescript, security | [S5](slices/S5.md) |
| S4 | An Opus bug finder reviews every slice | 4, 12, 14 | `agents/bug-finder.md` (new), `agents/pilot.md`, `agents/pilot-co-pilot.md`, `deck/lane-ticket.mjs`, `agents/pilot-implementer.md`, `rules/orchestration.md`, `scripts/shipped-rules.json`, `scripts/test/review-step.test.mjs`, `scripts/test/review-contract.test.mjs`, `docs/design/code-review-overhaul/evidence/after.md` (new) | S3 (`pilot-implementer.md`, `orchestration.md`), S5 (the after-run reads every reviewer) | typescript, security | [S4](slices/S4.md) |
| S6 | Every review finding is logged and `pilot review-stats` counts them | 15 | `scripts/trailers.mjs`, `scripts/review-stats.mjs` (new), `bin/pilot.mjs`, `agents/pilot-implementer.md`, `agents/pilot-co-pilot.md`, `scripts/test/review-stats.test.mjs` (new), `scripts/test/review-step.test.mjs` | S4 (`pilot-implementer.md`, `pilot-co-pilot.md`, `review-step.test.mjs`) | typescript, security | [S6](slices/S6.md) |
| S7 | Version bump | 15, 16 | `package.json`, `package-lock.json`, `.claude-plugin/plugin.json` | S6 (its review is the first one logged by `review-stats`) | typescript | [S7](slices/S7.md) |
| S8 | *added*: the silent-failure hunter keeps error-path findings under the contract | 8 | `agents/silent-failure-hunter.md`, `vendor/toolbox.md`, `VENDOR.md` | S2 | typescript, security | [S8](slices/S8.md) |
| S9 | *added*: a checklist's security items survive the contract's input-dependence line | 9 | `skills/code-review/SKILL.md`, `vendor/review.md`, `VENDOR.md` | S2 | typescript, security | [S9](slices/S9.md) |
| S10 | *added*: merge the pilot branch after gate-tooling landed | – | the merge commit, `scripts/shipped-rules.json` | S5 | typescript | [S10](slices/S10.md) |
| S11 | *added*: a second frozen diff that holds a known defect | 4 | `docs/design/code-review-overhaul/evidence/{second-diff,before-2,after-2}.md` (new) | S7 | typescript | [S11](slices/S11.md) |
| S12 | *added*: reviewers preload the plugin's review contract (`pilot:code-review`), not Claude Code's built-in `code-review` skill; F11; both after-runs re-run | 4, 7, 12, 14 | `agents/*-reviewer.md`, `agents/bug-finder.md`, `agents/silent-failure-hunter.md`, `skills/code-review`, `scripts/test/review-contract.test.mjs`, `evidence/after-l9.md`, `evidence/after-2-l9.md` | S11 | typescript, security | [S12](slices/S12.md) |
| S13 | *added*: one review row per reviewer spawn | 15 | `agents/pilot-implementer.md`, `scripts/review-stats.mjs`, `scripts/test/review-stats.test.mjs`, `scripts/test/review-step.test.mjs`, `docs/design/code-review-overhaul/slices/S6.md` | S6 | typescript, security | [S13](slices/S13.md) |
| S14 | *added*: resume through a merged feature; a landing's resume never keeps a path the feature deleted | 16 | `scripts/sync.mjs`, `scripts/test/sync-resume.test.mjs`, `scripts/gate.mjs` | S12, S13 | typescript, security | [S14](slices/S14.md) |
| S15 | *added*: the bug finder sweeps the whole feature once (the user's pivot) | 11, 12, 15 | (this file's list) | S14 | typescript, security | [S15](slices/S15.md) |
| S16 | *added*: spec 4 re-measured on a whole-feature diff with known defects | 4, 12 | `docs/design/code-review-overhaul/evidence/{feature-diff,before-3,after-3}.md` (new) | S15 | typescript | [S16](slices/S16.md) |

S1 is the walking skeleton. Its implementer runs the before review first, then the contract reaches one real reviewer
and is vendored end to end. S4's after-run needs the whole review, so it follows S3 and S5. S7 is the first slice
reviewed under the finished review and logging, so its review is spec 15's live evidence.

red team: S1's before-run reviews a diff whose base, `7e41a7f7`, is not on the feature base. S1 therefore runs the
reviewer in a detached worktree at `6ee8dfdf`, where the diff resolves. S2 and S5 both own
`agents/security-reviewer.md`, so S5 comes after S2. S1, S2, S4 and S5 all extend `review-contract.test.mjs`, and the
`after` chain keeps them from running at once. S3, S4 and S6 each own `pilot-implementer.md`, so they run in that
order. S4's new agent type would be refused by `measure-prompt.test.mjs`'s "only the crew" test and by
`lane-ticket.mjs`'s set, so both are in S4's files. `methodology-skills.test.mjs:19` lists `code-review` as a
mattpocock skill and goes red once S1 changes its upstream, so it is in S1. S6's `Review` key reaches the
`pilot integrate` argv, so the existing `trailerRefusal` rule must cover it; S6 extends the rule and builds no
second one. S7 against concurrent landings: it bumps from the tip at build time (A6). S1 is about 150 authored
lines plus about 200 lines of verbatim Apache-2.0 text; the licence text does not count against the cap (`main`).

## 9. Acceptance evidence

1. The ADR's Sources and Comparison tables (spec 1, 2) and §3 Overhaul, signed at Gate 1 (spec 3).
2. `evidence/before.md`: today's TypeScript reviewer on the frozen diff, its table copied exactly (spec 4).
3. `npm test` green, with `review-contract.test.mjs` showing 10 of 10 reviewers on the contract (spec 7, 8).
4. `node scripts/measure-prompt.mjs`: each changed agent's row before and after (spec 14).
5. `evidence/after.md`: the same brief on the same diff, with the bug finder and the validators. QA judges each row
   of both tables as a real defect or a false positive (spec 4, 9, 10, 11, 12, 13).
6. `build-vendor-ledger --check` passes, and the grep for API keys and workflows returns 0 lines (spec 5, 6).
7. `pilot review-stats` after S7: rows for the language reviewer, the bug finder and the validators, with tokens,
   before and after the bug finder (spec 15). The version is one patch above the tip in all 3 files (spec 16).

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | integrated | `slice/code-review-overhaul-s1` | – | – | – | 1, 2, 4, 5, 6, 7, 9, 10, 14 |
| S2 | integrated | `slice/code-review-overhaul-s2` | – | – | S1 | 7, 8, 9, 14 |
| S3 | integrated | `slice/code-review-overhaul-s3` | – | – | S1 | 11, 14 |
| S5 | integrated | `slice/code-review-overhaul-s5` | – | – | S1, S2 | 6, 13, 14 |
| S4 | integrated | `slice/code-review-overhaul-s4` | – | – | S3, S5 | 4, 12, 14 |
| S6 | integrated | `slice/code-review-overhaul-s6` | – | – | S4 | 15 |
| S7 | integrated | `slice/code-review-overhaul-s7` | – | – | S6 | 15, 16 |
| S8 | integrated (added) | `slice/code-review-overhaul-s8` | – | – | S2 | 8 |
| S9 | integrated (added) | `slice/code-review-overhaul-s9` | – | – | S2 | 9 |
| S10 | integrated (added) | `slice/code-review-overhaul-s10` | – | – | S5 | – |
| S11 | integrated (added) | `slice/code-review-overhaul-s11` | – | – | S7 | 4 |
| S12 | integrated (added) | `slice/code-review-overhaul-s12` | – | – | S11 | 4, 7, 12, 14 |
| S13 | integrated (added) | `slice/code-review-overhaul-s13` | – | – | S6 | 15 |
| S14 | integrated (added) | `slice/code-review-overhaul-s14` | – | – | S12, S13 | 16 |
| S15 | integrated (added) | `slice/code-review-overhaul-s15` | – | – | S14 | 11, 12, 15 |
| S16 | integrated (added) | `slice/code-review-overhaul-s16` | – | – | S15 | 4, 12 |
| feature | in QA | `feat/code-review-overhaul` | #261 | – | S1–S16 | 1–16 |
