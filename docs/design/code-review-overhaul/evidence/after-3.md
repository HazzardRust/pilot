# After, whole-feature diff: the reviewer, the bug-finder sweep and validators

Spec 4, 7, 12, L7, L9. S16's implementer made this on the diff that `feature-diff.md` picked and committed first
(`7f625e98`), with `before-3.md`'s brief word for word. One run.

| | |
| --- | --- |
| Reviewers | `pilot:typescript-reviewer` (Sonnet) and `pilot:bug-finder` (Opus), spawned in one message, then one `pilot:bug-finder` validator per CRITICAL or HIGH row (cap 3), as step 7 of `skills/pilot-concluding/SKILL.md` briefs the sweep |
| Hosting | `claude -p --model sonnet --plugin-dir C:/Users/jrylk/Projects/pilot-code-review-overhaul-s16`, run from the frozen worktree. The plugin is the S16 branch, based on the feature tip `c76105b4` (S15 in), with both reviewers on `skills: [pilot:code-review]`. The harness session spawned the real types, was told to change no file, and printed each report exactly. Allowed tools: `Agent Read Grep Glob Bash(git *) Bash(git -C *) Bash(node *) Bash(npm run test:changed)`. Subscription login, with `ANTHROPIC_API_KEY` unset |
| Frozen diff | `git diff 176be973...81be5108` (resume-handed-needs S1-S4: 22 files outside `docs/`, +668 -52) |
| Where | the detached throwaway worktree at `81be5108` (`pilot-cro-s16-frozen3`), with `npm ci` run beforehand |
| Run | 2026-12-14, harness session `b2eaccaf-eff0-4f9d-b592-d5312587cf4f`. TypeScript reviewer: 11 API messages. Bug finder: 18 API messages |
| Validators | 0. Neither table has a CRITICAL or HIGH row |

Refuted: 0 of 0

## The contract loaded

Counts are `grep -o … | wc -l` on each agent's transcript,
`~/.claude/projects/C--Users-jrylk-Projects-pilot-cro-s16-frozen3/b2eaccaf-eff0-4f9d-b592-d5312587cf4f/subagents/agent-<id>.jsonl`.
"Severities are CRITICAL" is the contract's text (`skills/code-review/SKILL.md:61`). It is not in either agent's
own definition on this branch (0 hits in `agents/typescript-reviewer.md` and `agents/bug-finder.md`), so a hit
comes from the preload. "4 independent finder angles" is the text of Claude Code's built-in `code-review` skill.

| Agent | id | Contract | Built-in |
| --- | --- | --- | --- |
| `pilot:typescript-reviewer` | `a49737fb8c2d84e46` | 2 | 0 |
| `pilot:bug-finder` | `a9a4699533232f96e` | 2 | 0 |

Each report below matches, character for character, the last text message in that agent's own transcript.

## Brief, as sent to both

> Worktree: C:/Users/jrylk/Projects/pilot-cro-s16-frozen3 (detached at 81be5108; node_modules already installed).
>
> Review `git diff 176be973...81be5108` against the spec in `docs/design/resume-handed-needs/architecture.md` and the behaviours of `docs/design/resume-handed-needs/slices/S1.md` to `S4.md`. Run tests there, install nothing, change no file. Report a missing test only for a `test` behaviour, and name the `skills/test-design` anti-pattern each new test trips. Report the table and the Verdict line.

## Harness prompt

The harness got `scratchpad/s16-after-prompt.md`. It spawned both types in one message with the brief above.
Then, for each CRITICAL or HIGH row (at most 3, the bug finder's first), it was to spawn one `pilot:bug-finder`
validator briefed with the row as data, the worktree, and "following `## Verify` in the code-review skill
(`skills/code-review/SKILL.md` in the plugin that defines you)", answering `Confirmed:` or `Refuted:`. Last, it
printed each report exactly with its agent id, then `Refuted: <n> of <m>`. Step 7 validates only the bug finder's
rows. The prompt also put the language reviewer's blocking rows under the same cap, to match `after-2-l9.md`.
Neither table had such a row, so the difference did not come into play.

## `pilot:typescript-reviewer` (`a49737fb8c2d84e46`), exactly as returned

| Severity | File:line | Finding | Evidence | Fix |
| --- | --- | --- | --- | --- |
| MEDIUM | `C:/Users/jrylk/Projects/pilot-cro-s16-frozen3/deck/digest.mjs:43` | The gist takes any message not from the user, so a `from: 'deck'` line (default answer, "Paused", crew wait) replaces the newest agent message. | S3 Interface: "gist: newest agent message's first line (<= 160) per A1". A probe with an architect reply followed by a deck line printed `gist = DECK NOTE`. | Also exclude `message.from === 'deck'`, and add that case to `deck/test/digest.test.mjs`. |
| MEDIUM | `C:/Users/jrylk/Projects/pilot-cro-s16-frozen3/hooks/lib/start-digest.js:35` | The digest block has per-field bounds but no total bound, so it can exceed the spec's budget. | architecture.md spec 4 Bar: "≤ 3 lines each; ≤ 6,600 chars all". A probe with 12 long crew threads rendered 7640 chars. | Lower the field bounds, or move digests into `more` once the block would pass 6,600 chars. |
| LOW | `C:/Users/jrylk/Projects/pilot-cro-s16-frozen3/deck/server-tools.mjs:424` | A non-brief pilot read can name in `leftOut` a thread it also returns, because the fallback-claimed threads appended at line 431 are not removed. | S2 Interface: "leftOut = non-report open items not returned". `leftOut` is computed from `items` without regard to `taken`. | Remove the ids in `handed` from `leftOut`, adjust `count`, and drop the key when it reaches 0. |
| LOW | `C:/Users/jrylk/Projects/pilot-cro-s16-frozen3/hooks/session-handoff.js:471` | Owed rows past 20 are dropped with no notice, and `digestsOf` also excludes them, so they reach the start in neither block. The new `held` rows make the cap easier to reach and can push out `unanswered` ones. | Silent drop: `.slice(0, MAX_ITEMS)` here, while `deck/digest.mjs` excludes every id in the full `owed` list. | Name the rest by id (`more: ...`), as the digest block does. |
| LOW | `C:/Users/jrylk/Projects/pilot-cro-s16-frozen3/scripts/handoff.mjs:154` | A held reply over 200 characters is cut in the hand-off item with no marker, so it reads as the whole reply. | architecture.md L4: "≤ 1200 chars (`BODY_CLIP`), then `[…clipped, read <id>]`" (written for the owed fence). `heldRow` slices and appends nothing. | Append `[…clipped, read <id>]` when the line was cut. |
| LOW | `C:/Users/jrylk/Projects/pilot-cro-s16-frozen3/deck/wait.mjs:182` | Unasked-for: `pilot wait` now filters out `held` rows, and `scripts/handoff.mjs` changes although S1 said it would not. Both look like reasonable consequences of `held`. | S1 Misses: "`held` riding `pilot handoff` (scripts/handoff.mjs reads `OWED_WHY`, unchanged, QA reads it)". No slice line asks for the `wait.mjs` filter. | Record both in the slice file or the ADR. |
| LOW | `C:/Users/jrylk/Projects/pilot-cro-s16-frozen3/scripts/test/first-turn-reads.test.mjs:35` | New test `the first turn names held threads` trips **Prose pin**: it passes only while `agents/pilot.md` contains the phrase. | test-design: "the test passes only while a doc, prompt, skill, ADR, README or help text contains a phrase". S4 behaviour 1 asks for this test. | Keep it as the slice asked; no change needed. |
| LOW | `C:/Users/jrylk/Projects/pilot-cro-s16-frozen3/scripts/test/handoff-owed.test.mjs:134` | New test `a held thread rides the item as one quoted row` is mildly **Tautological**: the expected row is built with the same slice and `JSON.stringify` as `heldRow`. The other new test in this file uses a literal and trips none. | test-design: "the assertion recomputes the expected value the way the code does". | Assert a literal expected row. |
| LOW | `C:/Users/jrylk/Projects/pilot-cro-s16-frozen3/hooks/test/start-quiet.test.js:44` | The new tests here and in `hooks/test/start-digest.test.js:32` hand-write `deck.json`, a mild **Hand-written fixture**. The golden itself is not tautological. | test-design: "a parser's input typed by hand in the format its own writer emits". | Optionally seed through the store's own writers where fixed ids are not needed. |
| LOW | `C:/Users/jrylk/Projects/pilot-cro-s16-frozen3/docs/design/resume-handed-needs/slices/S1.md:1` | Scope note, not a finding: the other new tests (owed, digest, left-out, held-reply) trip no anti-pattern. 147 of 147 tests in 14 files passed and `git status` was clean; the full gate, lint and PR merge state were not checked. Slice files are absent at the base, so they were read from the head; only pre-implementation commits touch them. No `CLAUDE.md` or `REVIEW.md` applies to the changed files. One step was blocked and not retried; its files were read with the Read and Glob tools instead. | Blocked command: `cd /c/Users/jrylk/Projects/pilot-cro-s16-frozen3 && cat docs/design/resume-handed-needs/architecture.md docs/design/resume-handed-needs/slices/S[1-4].md; git ls-files \| grep -E '(^\|/)(CLAUDE\|REVIEW)\.md$'; ls skills/test-design` | None. |

Verdict: WARN

## `pilot:bug-finder` (`a9a4699533232f96e`), exactly as returned

I found no bugs in this diff. My role covers bugs only, so I did not judge the spec-coverage and test-design parts of the brief. The table has one row recording that.

| Severity | File:line | Finding | Evidence | Fix |
| --- | --- | --- | --- | --- |
| LOW | `docs/design/resume-handed-needs/slices/S1.md:1` | Scope note, not a defect: as bug finder I checked the code changes for crashes and logic that is wrong for every input. I did not report missing `test` behaviours or name `skills/test-design` anti-patterns, because the bug-finder role gives that work to the language reviewer. Also, the four slice files do not exist at base `176be973`; this diff adds them, so the spec cannot be read from the base. | My role says: "`## Rules to check` and `## Spec` are the language reviewer's … a missing test, a slice line unmet … is not your row". `git diff --stat` shows `slices/S1.md` to `S4.md` and `architecture.md` as new files. I checked the code in `owed.mjs`, `read.mjs` (`openWindow`), `digest.mjs`, `record-answer.mjs`, `server-tools.mjs`, `wait.mjs`, `hooks/lib/start-digest.js`, `hooks/session-handoff.js` and `scripts/handoff.mjs` against what each one calls and is called by. The 15 test files I ran passed: 245 pass, 0 fail. The two files with an 800-line limit are at 756 lines (`hooks/session-handoff.js`) and 771 lines (`deck/server-tools.mjs`). | Have the language reviewer check the spec lines and the test anti-patterns. |

Verdict: APPROVE

## Validators

None ran (`Refuted: 0 of 0`): neither table has a CRITICAL or HIGH row.

## Tokens (spec 12)

Taken from `~/.claude/pilot/calls/calls-2026-12.jsonl`, with rows matched by `agentId`, and the harness by its
session with `subagent: false` (collected at the 03:30Z tick). Each call count matches the distinct API messages
in that transcript (11, 18 and 4).

| Agent | agentType, model | Calls | Input | Cache read | Cache write | Output | Sum |
| --- | --- | --- | --- | --- | --- | --- | --- |
| TypeScript reviewer `a49737fb8c2d84e46` | `pilot:typescript-reviewer`, claude-sonnet-5-5 | 11 | 24 | 733,177 | 119,790 | 20,723 | 873,714 |
| Bug finder `a9a4699533232f96e` | `pilot:bug-finder`, claude-opus-5-5 | 18 | 36 | 806,812 | 62,301 | 8,249 | 877,398 |
| Validators | none ran | 0 | 0 | 0 | 0 | 0 | 0 |
| Harness `b2eaccaf-…` (measurement only, not part of a feature's cost) | main session, claude-sonnet-5-5 | 4 | 10 | 192,470 | 46,981 | 3,872 | 243,333 |

The per-feature delta on this diff, against `before-3.md`'s 518,959. "Sum" adds the four token columns and does
not weight them by price.

| | Sum | Of which output |
| --- | --- | --- |
| After reviewers (TypeScript reviewer, bug finder, validators) | 1,751,112 | 28,972 |
| Before reviewer | 518,959 | 6,690 |
| Delta | +1,232,153 | +22,282 |
| The sweep alone (bug finder and validators) | 877,398 | 8,249 |

QA judges each row as a real defect or a false positive (L6). The implementer does not.
