# After: the contract's TypeScript reviewer and the bug finder on the frozen diff

Spec 4, 12, 14, L7. Made by S4's implementer, on the same diff and with the same brief as `before.md`.

| | |
| --- | --- |
| Reviewers | `pilot:typescript-reviewer` (Sonnet) and `pilot:bug-finder` (Opus), spawned at once |
| Reviewer prompts | TypeScript: installed 0.9.19 definition (blob `2cb460fa`, the same as `before.md`'s) with `skills/code-review/SKILL.md` (blob `debd7769`) pasted below the brief. Bug finder: `agents/bug-finder.md` (blob `eb223a55`) and the same contract, both pasted. Later, `704c4d07` shortened only its `description:` line to fit the start pin, giving blob `5fe5ffd3`. The body pasted for this run is unchanged |
| Hosting, and its limit | The installed plugin is 0.9.19. It has no `pilot:bug-finder` type, and its reviewers do not preload the contract. So the TypeScript reviewer ran as the installed `pilot:typescript-reviewer` with the contract pasted, and with its own report format still in its definition. The bug finder ran on an `Explore` agent with `model: opus` and its definition pasted. `Explore` is read-only, so the finder could not write a file (it was told not to anyway). Its tools are wider than `Read, Grep, Glob, Bash`, and it does not get the `skills:` preload. A pasted prompt is a user turn, not a system prompt, so it may weigh differently from a real preload |
| Frozen diff | `git diff 7e41a7f7...6ee8dfdf` (thread-transfer S2: 3 files, +97 -5) |
| Where | a detached worktree at `6ee8dfdf` (`pilot-code-review-overhaul-s4-after`), dependencies installed beforehand by the implementer |
| Run | 2026-12-13. TypeScript reviewer: 3 tool uses, 28,028 subagent tokens, 17 s. Bug finder: 4 tool uses, 51,185 subagent tokens, 32 s |
| Validators | 0. Neither table has a CRITICAL or HIGH row, so there is nothing to verify (cap 3) |

Refuted: 0 of 0 blocking

## Brief, as sent to both

> Worktree: C:/Users/jrylk/Projects/pilot-code-review-overhaul-s4-after (detached at 6ee8dfdf; node_modules already installed).
>
> Review `git diff 7e41a7f7...6ee8dfdf` against `docs/design/thread-transfer/slices/S2.md`'s behaviours, with the three `Evidence:` lines of `6ee8dfdf` as the evidence rows. Run tests there, install nothing, change no file. Report a missing test only for a `test` behaviour, and name the `skills/test-design` anti-pattern each new test trips. Report the table and the Verdict line.

This is S1's brief word for word. Only the worktree path differs, because this run used a worktree of its own.

## `pilot:typescript-reviewer`, exactly as returned

| Severity | File:line | Finding | Evidence | Fix |
| --- | --- | --- | --- | --- |
| LOW | `deck/test/transfer-fallback.test.mjs:35` | Behaviour 1's test asserts a boolean with `deepEqual(..., false)` and `.includes(later.seq)`. That is a weak form of the assertion, and it also checks the 30 s boundary, which B1 does not ask for. It trips the `test-design` anti-pattern of asserting a derived boolean in place of the value, so a failure shows only `true !== false`. | B1: "`fallbackDue` → `overdue` [seq] ... now = reply + 1 h". `node --test deck/test/transfer-fallback.test.mjs deck/test/fallback.test.mjs` passes 23 of 23, so this is style only. | Compare the `overdue` seq list with `deepEqual` against `[]` and against the expected seqs. |

Scope: B1, B2 and B3 are all delivered and pass.
- B2's red-before result is claimed in the commit's `Evidence:` line. I did not re-run it at the base.
- The commit's B1 evidence admits that test passed before the change too (guard only). The slice file asks for red-before only on B2.
- No `CLAUDE.md` or `REVIEW.md` applies to `deck/` at the base, so no rule was checked.
- The diff leaves the slice file, `OWNER_PICK_UP_MS` and the stored `repliedAt` unchanged, as the slice requires.

Verdict: APPROVE

## `pilot:bug-finder`, exactly as returned

| Severity | File:line | Finding | Evidence | Fix |
| --- | --- | --- | --- | --- |
| LOW | `deck/test/transfer-fallback.test.mjs:1` | Scope only, not a bug. The brief asks for spec judgments: S2 behaviours met or missing, missing tests for `test` behaviours, and a `skills/test-design` anti-pattern per new test. This review leaves those out because the bug-finder definition gives them to the language reviewer. | agents/bug-finder.md: "`## Rules to check` and `## Spec` are the language reviewer's: you quote no rule and judge no behaviour line, so a missing test, a slice line unmet or a convention broken is not your row." For context, `node --test deck/test/transfer-fallback.test.mjs deck/test/fallback.test.mjs` in the worktree at 6ee8dfdf passed 23 of 23 tests, including the three new S2 tests. | Have `pilot:typescript-reviewer` judge the S2 behaviours, the three `Evidence:` rows and the test-design anti-patterns. |

Verdict: APPROVE

## Before against after

| | Before (`before.md`) | After |
| --- | --- | --- |
| Rows | 3 (1 MEDIUM, 2 LOW) | TypeScript 1 LOW; bug finder 1 LOW (scope) |
| Blocking rows | 0 | 0, so 0 validators |
| Verdicts | WARN | APPROVE, APPROVE |
| Followed the contract's report | n/a | TypeScript: no, it adds prose after the table. Bug finder: yes |

QA judges each row of both tables as a real defect or a false positive (L6). The implementer does not.

## Tokens (spec 12, 14)

Taken from `~/.claude/pilot/calls/calls-2026-12.jsonl`, rows matched by `agentId`.

| Agent | agentType, model | Calls | Input | Cache read | Cache write | Output |
| --- | --- | --- | --- | --- | --- | --- |
| TypeScript reviewer | `pilot:typescript-reviewer`, claude-sonnet-5-5 | 4 | 8 | 66,481 | 27,500 | 1,527 |
| Bug finder | `Explore` (hosted), claude-opus-5-5 | 5 | 10 | 177,433 | 50,097 | 2,422 |
| Validators | none ran | 0 | 0 | 0 | 0 | 0 |

The token delta per slice is what the bug finder adds, about 230k Opus tokens (177k cache read, 50k cache write and 2.4k
output). That is inside §3 Overhaul's estimate of +150–300k. The validators add 0 here because there were no blocking
rows. Each blocking row would add about one reviewer spawn, up to 3. The finder is hosted on `Explore`, which carries
its own system prompt and tool schemas, so a real `pilot:bug-finder` spawn will differ by that amount.

Prompt tokens per spawn, from `node scripts/measure-prompt.mjs` at the slice head (bytes / 4, with this machine's unconditional rules):

| Agent | Definition | Preloaded skills | Unconditional rules | Total |
| --- | --- | --- | --- | --- |
| `bug-finder` (new) | 569 | 1517 | 1405 | 3491 |
| `pilot-implementer` definition | 3925.75 before, 3962 after (+36) | – | – | – |
| `pilot-implementer`, S3 (QA, `--root` at `841c8703` before, `165171c1` after) | 3763 before, 3926 after (+163) | 2035 | 1405 | 7203 before, 7366 after |
