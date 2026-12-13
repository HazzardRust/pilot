# After on the contract, first diff: the reviewer and bug finder with the preload fixed

Spec 4, 7, 12, 14, L7, L9. S12's implementer made this on the same diff and with the same brief as `before.md` and
`after.md`. It differs from `after.md` in one way: the agents preload `pilot:code-review`, and the transcript grep
below shows that the contract is what they loaded. `after.md` stands as recorded.

| | |
| --- | --- |
| Reviewers | `pilot:typescript-reviewer` (Sonnet) and `pilot:bug-finder` (Opus), spawned at once, then one validator per CRITICAL or HIGH row (cap 3), per `agents/pilot-implementer.md` |
| Hosting | `claude -p --model sonnet --plugin-dir C:/Users/jrylk/Projects/pilot-code-review-overhaul-s12`, run from the frozen worktree. The plugin is the S12 branch from `fb4d0712` on (rebased as `f9d4bc78`), with every reviewer on `skills: [pilot:code-review]`. The harness session spawned the real types and was told to change no file. Allowed tools: `Agent Read Grep Glob Bash(git *) Bash(git -C *) Bash(node --test *) Bash(npm run test:changed)` |
| Frozen diff | `git diff 7e41a7f7...6ee8dfdf` (thread-transfer S2: 3 files, +97 -5) |
| Where | the detached throwaway worktree at `6ee8dfdf` (`pilot-cro-s12-frozen1`), `npm ci` done beforehand |
| Run | 2026-12-14, harness session `d71322d8-b252-4f3a-8494-65596d76c8f8`. TypeScript reviewer: 11 tool uses. Bug finder: 5 tool uses |
| Validators | 0. Neither table has a CRITICAL or HIGH row |

Refuted: 0 of 0 blocking

## The contract loaded

Counts are `grep -o … | wc -l` on each agent's transcript,
`~/.claude/projects/C--Users-jrylk-Projects-pilot-cro-s12-frozen1/<session>/subagents/agent-<id>.jsonl`. "Severities
are CRITICAL" is the contract's text (`skills/code-review/SKILL.md` `## Report`). "4 independent finder angles" is the
built-in `code-review` skill's text.

| Agent | id | Contract | Built-in |
| --- | --- | --- | --- |
| `pilot:typescript-reviewer` | `a69e7f9091dc793ed` | 2 | 0 |
| `pilot:bug-finder` | `a5d17b1c893914414` | 2 | 0 |

## Brief, as sent to both

> Worktree: C:/Users/jrylk/Projects/pilot-cro-s12-frozen1 (detached at 6ee8dfdf; node_modules already installed).
>
> Review `git diff 7e41a7f7...6ee8dfdf` against `docs/design/thread-transfer/slices/S2.md`'s behaviours, with the three `Evidence:` lines of `6ee8dfdf` as the evidence rows. Run tests there, install nothing, change no file. Report a missing test only for a `test` behaviour, and name the `skills/test-design` anti-pattern each new test trips. Report the table and the Verdict line.

This is `after.md`'s brief word for word, except the worktree path, because this run used a worktree of its own.

## `pilot:typescript-reviewer` (`a69e7f9091dc793ed`), exactly as returned

| Severity | File:line | Finding | Evidence | Fix |
| --- | --- | --- | --- | --- |
| LOW | `C:/Users/jrylk/Projects/pilot-cro-s12-frozen1/deck/test/transfer-fallback.test.mjs:55` | The B1 evidence row says the reply is overdue at its typed time + 30 s, but the test never asserts that moment; it checks not overdue at +29 s, then overdue at +60 min. Behaviour 1 itself is met. | Evidence row: "overdue through fallbackDue at its own typed time + 30 s and not at +29 s". Line 55 is `fallbackDue(ALPHA, typedAt + 60 * MINUTE, never)`. | Add an assertion at `typedAt + PICK_UP`, or reword the evidence row to say "+1 h". |
| LOW | `C:/Users/jrylk/Projects/pilot-cro-s12-frozen1/deck/test/transfer-fallback.test.mjs:82` | `passedAt reads only the carrying pass` trips **Hand-written fixture**: its typed second pass carries the same `seq` as the first, which the real writer never produces, because a second pass gives the reply a new `seq` first. `passedAt` still returns the later time on real data. | `test-design`: "a parser's input typed by hand in the format its own writer emits". `deck/store-items.mjs` `addPilotMessage`: `for (const reply of inFlight) reply.seq = deck.seq = seqOf(deck) + 1;`. | Make the second pass with `addPilotMessage` from the analyst to another receiver, and assert that pass's `repliedAt`, moved to a distinct time. |
| LOW | `C:/Users/jrylk/Projects/pilot-cro-s12-frozen1/deck/test/transfer-fallback.test.mjs:1` | Scope note, not a defect. `transfer-fallback.test.mjs` and `fallback.test.mjs` passed 23/23, and `fallback.test.mjs` is unchanged. The other two new tests (lines 52 and 65 of the diff hunk, behaviours 1 and 2) trip no anti-pattern. B2's "red before" was confirmed by reading the base code, not by running it. `npm run test:changed` did not finish within 600 s and its result was not read. ESLint was not run. | Two blocked steps, neither retried: `cat /c/Users/jrylk/Projects/pilot-code-review-overhaul-s12/skills/test-design/SKILL.md` (the worktree's own `skills/test-design` was read instead), and `cat "C:/Users/jrylk/AppData/Local/Temp/claude/9eee2edbf93e3480/d71322d8-b252-4f3a-8494-65596d76c8f8/…/bu2qe65gl.output" \| tail -30; cd /c/Users/jrylk/Projects/pilot-cro-s12-frozen1 && git status --short; wc -l deck/store-runs.mjs deck/items-pass.mjs`. | Run `npm run test:changed` to completion before relying on the gate. |

Verdict: APPROVE

One change from the returned text: the third row's temp output path has one directory name cut to `…`, because that
word is retired under the repository's vocabulary guard. The transcript holds the path whole.

## `pilot:bug-finder` (`a5d17b1c893914414`), exactly as returned

| Severity | File:line | Finding | Evidence | Fix |
| --- | --- | --- | --- | --- |

Verdict: APPROVE

## Tokens (spec 12, 14)

From `~/.claude/pilot/calls/calls-2026-12.jsonl`, with rows matched by `agentId`.

| Agent | agentType, model | Calls | Input | Cache read | Cache write | Output |
| --- | --- | --- | --- | --- | --- | --- |
| TypeScript reviewer `a69e7f9091dc793ed` | `pilot:typescript-reviewer`, claude-sonnet-5-5 | 8 | 16 | 199,808 | 98,073 | 7,494 |
| Bug finder `a5d17b1c893914414` | `pilot:bug-finder`, claude-opus-5-5 | 5 | 10 | 78,748 | 10,649 | 1,807 |
| Validators | none ran | 0 | 0 | 0 | 0 | 0 |

The call counts match the distinct API messages in each transcript (8 and 5), so the log is complete for both.

## A run not used

A first run (harness session `5a1b9c87-4cac-49de-a41d-e9c425bb65fe`; TypeScript reviewer `a90c67d6cd9cd8246`, bug finder
`aaca5f4f7b12597c2`) also loaded the contract (2 and 0 hits in each). It was made with only `Agent` allowed, so each
reviewer's Bash calls, including the test runs and the base reads, were refused at the permission prompt. It is left
out because that harness limit, not the agents, shaped its rows. The run above is the same harness with the
read and test tools allowed.
