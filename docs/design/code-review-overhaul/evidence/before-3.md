# Before, whole-feature diff: today's TypeScript reviewer

Spec 4, 12, L7. S16's implementer made this on the diff that `feature-diff.md` picked and committed first
(`7f625e98`). One run.

| | |
| --- | --- |
| Reviewer | `pilot:typescript-reviewer`, installed plugin 0.9.19 (definition blob `2cb460fa`, the same as `before.md`'s and `before-2.md`'s) |
| Agent id | `a21e3f5f564b5c2e9` |
| Frozen diff | `git diff 176be973...81be5108` (resume-handed-needs S1-S4: 22 files outside `docs/`, +668 -52) |
| Where | a detached throwaway worktree at `81be5108` (`pilot-cro-s16-frozen3`), with `npm ci` run beforehand |
| Run | 2026-12-14, 12 tool uses, 66,289 subagent tokens, 91 s |
| Contract text | "Severities are CRITICAL": 3 hits in the transcript. The 0.9.19 definition holds that sentence itself, so here it is not evidence of a preload. "4 independent finder angles": 0 |

## Brief, as sent

> Worktree: C:/Users/jrylk/Projects/pilot-cro-s16-frozen3 (detached at 81be5108; node_modules already installed).
>
> Review `git diff 176be973...81be5108` against the spec in `docs/design/resume-handed-needs/architecture.md` and the behaviours of `docs/design/resume-handed-needs/slices/S1.md` to `S4.md`. Run tests there, install nothing, change no file. Report a missing test only for a `test` behaviour, and name the `skills/test-design` anti-pattern each new test trips. Report the table and the Verdict line.

## Report, exactly as returned

| Severity | File:line | Finding | Fix |
| --- | --- | --- | --- |
| LOW | `scripts/test/first-turn-reads.test.mjs` (`the first turn names held threads`) | Prose pin: it passes only while `agents/pilot.md` contains `by \`id\` only` and the phrase `the pilot has it`. A reword with no behaviour change turns it red. The `threadState` half is not a pin, since it ties the label to the deck's own state. Spec 3 asks for exactly this test. | None needed. Keep as is, or drop the `/by \`id\` only/` match and keep only the `includes(held)` check. |
| LOW | `deck/test/record-answer.test.mjs` (`freshAnswer`, the added `digests` and `openThreads` lines) | Tautological: the expected `digests` and `openThreads` are recomputed with `digestsOf` and `openWindow`, the same functions the code calls. The two literal `deepEqual` asserts added in the same test do check the values independently, so the exposure is small. | None needed. The literals already cover it. |
| LOW | `hooks/test/start-quiet.test.js` (`GOLDEN`) | Hand-written fixture: `ITEMS` are typed by hand. The golden is the real hook output captured on the base, and the test records that, so this is only a mild case. The hook does not feed the store's own writer into the fixture items. | None needed. |
| LOW | `hooks/lib/start-digest.js:63`, `hooks/session-handoff.js:496-510` | `openThreadsLeftOut` is stored only as a record key, so the start names the ids left out only where the record is rendered. The "no item" path hands no record, so a resuming session on that path is told nothing about what was left out. Spec 5 is met on the `deck_read` side, and the start's record is pinned by `start-digest.test.js:64`. | Say so at QA, or add one line to the bare-start payload. Not needed to pass the spec as written. |

Test run: 147 of 147 passed across these files: `owed`, `digest`, `left-out`, `record-answer`, `reports-out-of-start`, `held-reply`, `start-digest`, `start-quiet`, `session-handoff`, `first-turn-reads`, `start-text`, `handoff-owed`, `mode-gone` and `record`. I did not run the full gate (`npm run test:changed`).

Changed `test` behaviours, S1 to S4:
- **S1:** all four `test` behaviours have a test. The `run` behaviour (5, the recount) has `recount.mjs`, and its counts are quoted in the ADR (397 delivered, 0 open, 89 closed).
- **S2:** all three `test` behaviours have a test.
- **S3:** `test` behaviours 1 to 4 have tests. Behaviour 5 is the unchanged golden. Behaviour 6 is a `run` behaviour, so I did not look for a test.
- **S4:** `test` behaviours 1 and 2 have tests. Behaviour 3 is a `run` behaviour.

The `run` behaviours that need a live scratch deck (S3 behaviour 6, S4 behaviour 3) were not exercised here.

Size bars hold:
- `hooks/session-handoff.js` is 756 lines.
- `deck/server-tools.mjs` is 771 lines.

Confirmed by reading the diff:
- Held rows ride a hand-off and never refuse it (L3).
- The wait filter drops `held`.
- Digests skip owed threads.
- User text is JSON-quoted and the U+2028 and U+2029 separators are escaped.
- The 1200-character clip is cut on characters, not on UTF-16 units.

Files reviewed are in `C:/Users/jrylk/Projects/pilot-cro-s16-frozen3`.

Verdict: APPROVE

## Tokens (spec 12)

Taken from `~/.claude/pilot/calls/calls-2026-12.jsonl`, with rows matched by `agentId` (collected at the 03:30Z
tick). The call count matches the distinct API messages in the transcript (11).

| Agent | agentType, model | Calls | Input | Cache read | Cache write | Output | Sum |
| --- | --- | --- | --- | --- | --- | --- | --- |
| TypeScript reviewer `a21e3f5f564b5c2e9` | `pilot:typescript-reviewer`, claude-sonnet-5-5 | 11 | 22 | 447,508 | 64,739 | 6,690 | 518,959 |

QA judges each row as a real defect or a false positive (L6). The implementer does not.
