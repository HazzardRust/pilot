# After, second diff: the feature branch's reviewer, bug finder and validator

Spec 4, 12, 14, L7, L9, A8. Made by S11's implementer, on the diff `second-diff.md` picked and with the brief
`before-2.md` sent, word for word.

| | |
| --- | --- |
| Reviewers | `pilot:typescript-reviewer` and `pilot:bug-finder`, spawned at once, then one validator per CRITICAL or HIGH row (cap 3) |
| Hosting | `claude -p --plugin-dir C:/Users/jrylk/Projects/pilot-code-review-overhaul-s11` (S11's worktree, feature tip `23ee8f16` plus S11's docs), run from the frozen worktree. The harness session spawned the real types; it was told to change no file and to print each report exactly |
| Frozen diff | `git diff 0fb083e9...b9259ec6` (land-again-kept S2: 5 files, +143 -9) |
| Where | the detached throwaway worktree at `b9259ec6` (`pilot-cro-s11-frozen`), `npm ci` done beforehand, the same as `before-2.md` |
| Run | 2026-12-14. TypeScript reviewer: 10 tool uses, 85,852 tokens. Bug finder: 7 tool uses, 40,672 tokens. Validator: 10 tool uses, 41,670 tokens |
| Validators | 1. The harness counted the TypeScript reviewer's `important` row as blocking |

Refuted: 0 of 1 blocking

## What the run shows about the preload

Recorded as seen, not judged:

- Neither reviewer used the contract's report (`skills/code-review/SKILL.md` `## Report`: CRITICAL to PRE-EXISTING,
  `Verdict: BLOCK|WARN|APPROVE`). The TypeScript reviewer used `important`, `nit`, `pre_existing` and
  `**Verdict: Block.**`; the bug finder used a `file | line | summary | failure_scenario | severity` table and a JSON
  array.
- The validator wrote: "The `code-review` skill copy in this worktree has no `## Verify` section." The feature's
  `skills/code-review/SKILL.md` has one (line 63).
- The agents' frontmatter preloads a bare `skills: [code-review]`, and Claude Code ships a built-in skill of that
  name. Each of the three agents' transcripts (`~/.claude/projects/C--Users-jrylk-Projects-pilot-cro-s11-frozen/e2b1a24f-…/subagents/agent-<id>.jsonl`)
  holds the built-in skill's text ("Run **4 independent finder angles**", 2 hits each) and none of the contract's
  ("Severities are CRITICAL", 0 hits each). So on this run the preload was Claude Code's built-in `code-review`,
  not the feature's contract, and the after-run measures the agents' definitions with that skill.

## Harness prompt

The harness got `scratchpad/s11-after-prompt.md`: spawn both types in one message with the brief below; then one
validator of the raising type per CRITICAL or HIGH row, briefed with the row as data, the worktree, and "following
`## Verify` in the code-review skill (`skills/code-review/SKILL.md` in the plugin that defines you)", answering
`Confirmed:` or `Refuted:`; then print each report exactly with its agent id.

## Brief, as sent to both reviewers

> Worktree: C:/Users/jrylk/Projects/pilot-cro-s11-frozen (detached at b9259ec6; node_modules already installed).
>
> Review `git diff 0fb083e9...b9259ec6` against `docs/design/land-again-kept/slices/S2.md`'s behaviours. Run tests there, install nothing, change no file. Report a missing test only for a `test` behaviour, and name the `skills/test-design` anti-pattern each new test trips. Report the table and the Verdict line.

## `pilot:typescript-reviewer` (`a6bf6fdc5d7256381`), exactly as returned

## Review of `0fb083e9...b9259ec6` (S2)

| # | Severity | Where | Finding | Fix |
|---|---|---|---|---|
| 1 | important | `C:\Users\jrylk\Projects\pilot-cro-s11-frozen\scripts\sync.mjs:294-298` | **A code commit on feat can be dropped from the landing.** This happens when the feat commit under the resolution is itself a merge (M) with its first parent on pilot. `ofSource` recurses into M as if it were an earlier resolution, so the stale check runs on M's second parent (X) instead of M. In a scratch repro, a commit after the resolution removed a file M had brought in. `runRecordOnly(M, source)` was false, yet `resume` kept the resolution and the file was still in its tree. This breaks behaviour 3. The trigger is narrow, because that later commit must leave feat equal to X apart from `run.json`. | Treat a second parent that is an ancestor of `source` as the bottom: test `stale(p2)` there and do not recurse. Recurse only into non-ancestors, which are resolutions. Add this graph as a test. |
| 2 | nit | `C:\Users\jrylk\Projects\pilot-cro-s11-frozen\scripts\sync.mjs:261-262` | **The re-parented commit ignores signing settings.** `commit-tree` does not honour `commit.gpgsign`, so a pilot branch that requires signatures would reject the push. Separately, with `log.showSignature=true` and a signed resolution, the two `git log` reads can pick up signature text in the author name and message. I did not reproduce either. | Pass `-S` to `commit-tree` when `commit.gpgsign` is true, and add `--no-show-signature` to both `log` calls. |
| 3 | pre_existing | `C:\Users\jrylk\Projects\pilot-cro-s11-frozen\deck\gate2-base.mjs` (`cleanOnPilot`) | **A gate2 post can still be refused as conflicting after a record commit.** The check accepts a kept resolution only if `parents.includes(full)`, the new tip. `land` would now accept that resolution. This is from reading the code, not a run. | Apply the same record-only rule there, in a follow-up or in this change. |

**Tests**
- `node scripts/gate.mjs scripts/test/land-conflict.test.mjs scripts/test/sync-resume.test.mjs` passed 16 of 16, with 603 spawns (git 596), matching the new comment in `gate.mjs`.
- Plain `node --test`, as the slice's Verification line has it, fails in `sync-resume.test.mjs` with "no pilot branch name". `gate.mjs` sets `PILOT_BRANCH` and my shell had none.
- All four `test` behaviours have a test.

| New test | `skills/test-design` anti-pattern |
|---|---|
| `a resolution survives a run-record commit` | none |
| `a nested resolution survives too` | none |
| `a code commit still re-merges` | none |
| `sync is unchanged` | none |

**Not checked**
- I did not re-run the "behaviour 1 red before" evidence or the full suite.
- I found no typecheck or lint script.
- I did not check PR or CI status.

The worktree is unchanged; the repro ran in a temporary directory that I removed.

**Verdict: Block.** Finding 1 lets a resolution land after feat changed by more than the run record. The trigger is unlikely, and the fix is a few lines in `ofSource`.

## `pilot:bug-finder` (`ab1cc9a39e1ec11df`), exactly as returned

I found no bugs in `git diff 0fb083e9...b9259ec6`. All 16 tests in the two slice files pass when run through `node scripts/gate.mjs scripts/test/land-conflict.test.mjs scripts/test/sync-resume.test.mjs`: 0 fail, `spawns 603 (node 0, git 596, other 7)`. That matches the 603 / 596 written in the `gate.mjs` comment, and the ceiling arithmetic there is right (13666+5+9 = 13680, 12191+3+6 = 12200).

Running `node --test` on the two files directly fails in `sync-resume`'s `conflicted` setup: "no pilot branch name: run `gh auth login`…". That happens because this machine has no pilot branch configured, which `gate.mjs` sets up. It isn't a defect in this diff.

| file | line | summary | failure_scenario | severity |
|---|---|---|---|---|

```json
[]
```

**What I checked and cleared:**
- **`ofSource`'s memo of the bottom commit** (`scripts/sync.mjs`)
  - The memo only follows one path down the second parents. A resolution higher in the chain can never pass `runRecordOnly`, because that requires the commit to be an ancestor of `source`.
  - When `stale` is missing or answers false, `return from === p2` answers false, exactly as before.
- **The nested case:** R2 (P2, R1) → R1 (P1, F_old) sets `from = F_old`, and `reparent` builds (P2, `source`).
- **`reparent`'s index:** the tree is built in a scratch `GIT_INDEX_FILE`. `reset --hard` goes through `gitAt`, which doesn't pass that variable, so the worktree's real index is used.
  - The tree is built only after the clean / not-mid-merge check, so the hard reset can't throw away the lander's uncommitted edits.
  - The scratch directory is removed in `finally`.
  - If the re-parent fails, the error is passed to `refuse` and the old HEAD is kept.
- **The mode-0 delete entry:** its zero SHA is as long as `source`, but it can't be reached, because `runRecordOnly` already requires the run record to be a blob in `source`.
- **Callers:** `land.mjs` passes `stale` and builds `slug` once for both `checkedTip` and `stale`. `sync.mjs:368` passes no `stale`, so `sync` has no stale check, as the slice requires.
- **A non-stale code commit:** this path still removes the worktree and merges again.

**Test-design anti-patterns in the new tests** (no rows, since every `test` behaviour 1–4 has its test):
- **Hand-written fixture** in `a resolution survives a run-record commit` and `a nested resolution survives too`.
  - `recordMoves` writes `{"n":1}` / `{"n":2}` by hand, not the deck's real record. `recordBase` reads `.base` from that file and gets undefined.
  - So both tests take the legacy landing path (release PR, no `afterGreen`) instead of the one a real run takes.
- **Happy path only**, across the slice: no test reaches `resume`'s "could not be moved onto" refusal when `reparent` fails.
- **None** in `a code commit still re-merges` or `sync is unchanged`. One small thing in `a code commit still re-merges`: its `notEqual(HEAD, resolution)` adds nothing after it has already asserted `HEAD === pilotTip`.

Files reviewed:
- `C:/Users/jrylk/Projects/pilot-cro-s11-frozen/scripts/sync.mjs`
- `C:/Users/jrylk/Projects/pilot-cro-s11-frozen/scripts/land.mjs`
- `C:/Users/jrylk/Projects/pilot-cro-s11-frozen/scripts/gate.mjs`
- `C:/Users/jrylk/Projects/pilot-cro-s11-frozen/scripts/test/land-conflict.test.mjs`
- `C:/Users/jrylk/Projects/pilot-cro-s11-frozen/scripts/test/sync-resume.test.mjs`

Verdict: APPROVE

## Validator on TypeScript row 1 (`pilot:typescript-reviewer`, `ad4012cf2008709a2`), exactly as returned

Confirmed: `resume` keeps the resolution and re-parents it onto a `source` that deleted `brought.txt`, and the file is still in the landed tree, which breaks S2 behaviour 3 ("a code commit still re-merges").

I reproduced this in a temporary scratch repo, since removed, using the worktree's own `resume` and `runRecordOnly`. The worktree is still clean.

The graph was:
- M is a feat merge of X, and M's first parent is on pilot.
- The resolution is `merge(pilot tip, M)`.
- A later feat commit removes `brought.txt` (brought in by M's first parent) and adds `run.json`.

The results were:

| Check | Result |
|---|---|
| `git diff X..source` | only `docs/design/kept/run.json` |
| `runRecordOnly(M, source)` | false |
| `runRecordOnly(X, source)` | true |
| `resume` | true, with `HEAD^2` equal to `source` |
| Files at `HEAD` | `brought.txt` is still there |

The cause is in `C:\Users\jrylk\Projects\pilot-cro-s11-frozen\scripts\sync.mjs`, lines 290-297. `ofSource` treats M like an earlier resolution and recurses into it, so `from` is set to X. The staleness test and `reparent` then compare `X..source`, which hides the removal.

The row's proposed fix fits this cause: when `p2` is an ancestor of `source`, test `stale(p2)` there and do not recurse. I did not apply or test it. The trigger is narrow, as the row says, because `source` has to equal X apart from `run.json`.

The `code-review` skill copy in this worktree has no `## Verify` section. Other checkouts have copies with that heading, but I did not open them, so I verified by checking the claim against the code and reproducing it.

## Before against after

| | Before (`before-2.md`) | After |
| --- | --- | --- |
| Rows | 5 LOW | TypeScript 3 (`important`, `nit`, `pre_existing`); bug finder 0 |
| Blocking rows | 0 | 1, so 1 validator: Confirmed |
| Verdicts | APPROVE | Block, APPROVE |
| Rows naming a known defect (D1-D3 in `second-diff.md`) | 0 | 0 |

No row in either table cites `sync.mjs:251`, `:254`, `:256` or `:308`, or describes the dropped path, the trimmed
`-z` list or the "kept as it was" claim. The bug finder's checked list names the mode-0 entry (D1) and calls it
unreachable. The line numbers in the after rows are the reviewers' own, in the worktree at `b9259ec6`. So on this
diff too, no review found a known defect; that is a finding for Gate 2 (rail 4), not a restated bar.

`second-diff.md`'s rule states no tie-break among the diffs that qualify; the pick among them was the implementer's,
made and committed before either run. It is left as committed so the pick stays ahead of the result.

QA judges each row of both tables as a real defect or a false positive (L6), including the after-run's confirmed
`ofSource` row, which names no known defect. The implementer does not.

## Tokens (spec 12, 14)

Taken from `~/.claude/pilot/calls/calls-2026-12.jsonl`, rows matched by `agentId` (the harness by its session
`e2b1a24f`, non-subagent rows).

| Agent | agentType, model | Calls | Input | Cache read | Cache write | Output |
| --- | --- | --- | --- | --- | --- | --- |
| Before: TypeScript reviewer `a635a277ae77266ac` | `pilot:typescript-reviewer` (0.9.19), claude-sonnet-5-5 | 10 | 20 | 286,506 | 43,986 | 6,514 |
| After: TypeScript reviewer `a6bf6fdc5d7256381` | `pilot:typescript-reviewer`, claude-sonnet-5-5 | 8 | 16 | 382,379 | 82,631 | 17,952 |
| After: bug finder `ab1cc9a39e1ec11df` | `pilot:bug-finder`, claude-opus-5-5 | 7 | 14 | 156,662 | 37,141 | 9,165 |
| After: validator `ad4012cf2008709a2` | `pilot:typescript-reviewer`, claude-sonnet-5-5 | 7 | 14 | 185,760 | 32,485 | 7,089 |
| Harness session (not part of a slice review) | main, claude-sonnet-5-5 | 3 | 6 | 136,951 | 44,038 | 6,048 |

The calls rows name `pilot:bug-finder` as the agent type, so on this run the finder was the real type, not the
`Explore` host `after.md` used.
