# After on the contract, second diff: the reviewer and bug finder with the preload fixed

Spec 4, 7, 12, 14, L7, L9, A8. S12's implementer made this on the diff `second-diff.md` picked, with the brief that
`after-2.md` sent. It differs from `after-2.md` in one way: the agents preload `pilot:code-review`, and the transcript
grep below shows that the contract is what they loaded. `after-2.md` stands as recorded.

| | |
| --- | --- |
| Reviewers | `pilot:typescript-reviewer` (Sonnet) and `pilot:bug-finder` (Opus), spawned at once, then one validator per CRITICAL or HIGH row (cap 3), per `agents/pilot-implementer.md` |
| Hosting | `claude -p --model sonnet --plugin-dir C:/Users/jrylk/Projects/pilot-code-review-overhaul-s12`, run from the frozen worktree. The plugin is the S12 branch rebased as `f9d4bc78`, with every reviewer on `skills: [pilot:code-review]`. The harness session spawned the real types and was told to change no file. Allowed tools: `Agent Read Grep Glob Bash(git *) Bash(git -C *) Bash(node *) Bash(npm run test:changed)` |
| Frozen diff | `git diff 0fb083e9...b9259ec6` (land-again-kept S2: 5 files, +143 -9) |
| Where | the detached throwaway worktree at `b9259ec6` (`pilot-cro-s12-frozen2`), `npm ci` done beforehand |
| Run | 2026-12-14, harness session `1bcd6f4f-3cb7-4db1-a7d4-3f785fa97822`. TypeScript reviewer: 15 tool uses. Bug finder: 5 tool uses |
| Validators | 0. Neither table has a CRITICAL or HIGH row |

Refuted: 0 of 0 blocking

## The contract loaded

Counts are `grep -o … | wc -l` on each agent's transcript,
`~/.claude/projects/C--Users-jrylk-Projects-pilot-cro-s12-frozen2/<session>/subagents/agent-<id>.jsonl`. "Severities
are CRITICAL" is the contract's text. "4 independent finder angles" is the built-in `code-review` skill's text. On
`after-2.md`'s run, the counts were 0 and 2 for each agent.

| Agent | id | Contract | Built-in |
| --- | --- | --- | --- |
| `pilot:typescript-reviewer` | `a447c275756e01230` | 2 | 0 |
| `pilot:bug-finder` | `ae05b0fe6f31a3182` | 2 | 0 |

## Brief, as sent to both

> Worktree: C:/Users/jrylk/Projects/pilot-cro-s12-frozen2 (detached at b9259ec6; node_modules already installed).
>
> Review `git diff 0fb083e9...b9259ec6` against `docs/design/land-again-kept/slices/S2.md`'s behaviours. Run tests there, install nothing, change no file. Report a missing test only for a `test` behaviour, and name the `skills/test-design` anti-pattern each new test trips. Report the table and the Verdict line.

This is `after-2.md`'s brief word for word, except the worktree path, because this run used a worktree of its own.

## `pilot:typescript-reviewer` (`a447c275756e01230`), exactly as returned

| Severity | File:line | Finding | Evidence | Fix |
| --- | --- | --- | --- | --- |
| LOW | `C:\Users\jrylk\Projects\pilot-cro-s12-frozen2\docs\design\land-again-kept\slices\S2.md:26` | Scope note, not a defect: behaviours 1-4 are delivered, and none of the four new tests trips a `pilot:test-design` anti-pattern. One step was blocked (refused, not retried): `cd /c/Users/jrylk/Projects/pilot-cro-s12-frozen2 && git diff --stat 0fb083e9...b9259ec6 && ls docs/design/land-again-kept docs/design/land-again-kept/slices && git show 0fb083e9:docs/design/land-again-kept/slices/S2.md && git ls-tree -r --name-only 0fb083e9 \| grep -E '(CLAUDE\|REVIEW)\.md$'`. | The slice file and rule files were read from the worktree instead of the base (the slice file was not in the diff; no `CLAUDE.md` or `REVIEW.md` on a changed file's path turned up). `node scripts/gate.mjs` on the two test files passed 16/16. Plain `node --test` failed 15/16 with "no pilot branch name", because `PILOT_BRANCH` was not set. `npm run test:changed` and the red-before proof for behaviour 1 were not run. | None needed. |

Verdict: APPROVE

## `pilot:bug-finder` (`ae05b0fe6f31a3182`), exactly as returned

| Severity | File:line | Finding | Evidence | Fix |
| --- | --- | --- | --- | --- |

Verdict: APPROVE

## Tokens (spec 12, 14)

From `~/.claude/pilot/calls/calls-2026-12.jsonl`, with rows matched by `agentId`.

| Agent | agentType, model | Calls | Input | Cache read | Cache write | Output |
| --- | --- | --- | --- | --- | --- | --- |
| TypeScript reviewer `a447c275756e01230` | `pilot:typescript-reviewer`, claude-sonnet-5-5 | 7 | 14 | 265,782 | 59,183 | 9,395 |
| Bug finder `ae05b0fe6f31a3182` | `pilot:bug-finder`, claude-opus-5-5 | 6 | 12 | 100,926 | 27,071 | 4,093 |
| Validators | none ran | 0 | 0 | 0 | 0 | 0 |

The call counts match the distinct API messages in each transcript (7 and 6), so the log is complete for both.

## Runs not used

Both runs below also loaded the contract (2 contract hits and 0 built-in hits in each agent). Each is left out
because a harness limit, not the agents, shaped its rows. The run above is the same harness with that limit lifted.

| Harness session | Agents | Allowed tools | What the limit refused |
| --- | --- | --- | --- |
| `3ebf5b2b-1919-46bd-8585-98a1a0494f3f` | TypeScript `a811a8c485485b7f8`, bug finder `a5737a87e23a823cf` | `Agent` only | every Bash call. The TypeScript reviewer never read the diff |
| `91fa5c7e-f7b8-4c8c-ad1a-03285b1564b9` | TypeScript `aa678c75c62e64902`, bug finder `a607653f6abf4cffe` | as above, but `Bash(node --test *)` in place of `Bash(node *)` | `node scripts/gate.mjs …`. That is the only runner that sets `PILOT_BRANCH`, so plain `node --test` failed 15 of 16 on the environment |
