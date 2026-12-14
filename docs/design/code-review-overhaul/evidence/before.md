# Before: today's TypeScript reviewer on the frozen diff

Spec 4, L7. Made by S1's implementer before any review file changed.

| | |
| --- | --- |
| Reviewer | `pilot:typescript-reviewer`, installed plugin 0.9.19 |
| Reviewer prompt | `agents/typescript-reviewer.md` at commit `f04cded5` (blob `2cb460fa`, identical to the installed copy) |
| Frozen diff | `git diff 7e41a7f7...6ee8dfdf` (thread-transfer S2: 3 files, +97 -5) |
| Where | a detached worktree at `6ee8dfdf`, dependencies installed beforehand by the implementer |
| Run | 2026-12-13, 3 tool uses, 28,503 subagent tokens, 22 s |

## Brief, as sent

> Worktree: C:/Users/jrylk/Projects/pilot-code-review-overhaul-s1-before (detached at 6ee8dfdf; node_modules already installed).
>
> Review `git diff 7e41a7f7...6ee8dfdf` against `docs/design/thread-transfer/slices/S2.md`'s behaviours, with the three `Evidence:` lines of `6ee8dfdf` as the evidence rows. Run tests there, install nothing, change no file. Report a missing test only for a `test` behaviour, and name the `skills/test-design` anti-pattern each new test trips. Report the table and the Verdict line.

## Report, exactly as returned

| Severity | File:line | Finding | Fix |
| --- | --- | --- | --- |
| MEDIUM | `deck/test/transfer-fallback.test.mjs:79-83` | Trips the **hand-written fixture** anti-pattern. The second pass in behaviour 3 is typed by hand (`{ from: 'pilot', ..., carries: [seq] }` with `repliedAt: '2099-…'`) and pushed into the store file. It was not produced by `addPilotMessage`, so the test shares the helper's assumptions about a pass's shape instead of checking them against the real writer. | Make the second pass with the real writer, for example a second `addPilotMessage` to the analyst while the reply is still unpicked. If the writer refuses that, say so in a comment and keep the hand-written pass. |
| LOW | `deck/test/transfer-fallback.test.mjs:32-44` | Edits `repliedAt` in the store file to place the reply before the pass. This is the **implementation-coupled** anti-pattern: a side channel through the store's file shape. `fallback.test.mjs` does the same and the file header says so, so I judge it acceptable here. With the default `before = 0` the rewrite does nothing, and behaviours 1 and 3 pay for it. | Skip the file rewrite when `before` is 0. |
| LOW | `deck/test/transfer-fallback.test.mjs:41-42` | `assert.deepEqual` is used on a boolean (`….includes(seq), false`). `assert.equal` says the same thing. Behaviour 1 also adds a "not before 30 s" assertion that the spec does not list. | Use `assert.equal`. Keep or drop the extra assertion as you prefer. |

Verified:
- `node --test deck/test/transfer-fallback.test.mjs deck/test/fallback.test.mjs` gives 23 pass, 0 fail. `fallback.test.mjs` is unchanged.
- All three `test` behaviours have a test: B1 is `a passed thread with an unclaimed reply falls back to the pilot`, B2 is `a carried reply's pick-up clock starts at the pass`, and B3 is `passedAt reads only the carrying pass`. No missing test.
- The code matches the slice interface. `passedAt` is exported from `items-pass.mjs` and returns `undefined` when no pass carries the reply. `ownersTimeUp` takes the later of `repliedAt` and `passedAt`. The constants, the quiet window and the stored `repliedAt` are untouched, as the slice requires.
- I did not re-run the red-before proof for B2. The `Evidence:` line claims red at pass + 29 s, and I took that from the commit message. B1 is correctly marked as already green before the change, and B3 is a new pure helper.
- I ran no typecheck, eslint or `npm run test:changed`.

Verdict: WARN
