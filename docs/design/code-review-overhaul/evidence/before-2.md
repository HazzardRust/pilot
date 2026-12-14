# Before, second diff: today's TypeScript reviewer

Spec 4, L7, A8. Made by S11's implementer on the diff `second-diff.md` picked and committed first.

| | |
| --- | --- |
| Reviewer | `pilot:typescript-reviewer`, installed plugin 0.9.19 (definition blob `2cb460fa`, the same as `before.md`'s) |
| Agent id | `a635a277ae77266ac` |
| Frozen diff | `git diff 0fb083e9...b9259ec6` (land-again-kept S2: 5 files, +143 -9) |
| Where | a detached throwaway worktree at `b9259ec6` (`pilot-cro-s11-frozen`), `npm ci` done beforehand |
| Run | 2026-12-14, 11 tool uses, 45,559 subagent tokens, 247 s |

## Brief, as sent

> Worktree: C:/Users/jrylk/Projects/pilot-cro-s11-frozen (detached at b9259ec6; node_modules already installed).
>
> Review `git diff 0fb083e9...b9259ec6` against `docs/design/land-again-kept/slices/S2.md`'s behaviours. Run tests there, install nothing, change no file. Report a missing test only for a `test` behaviour, and name the `skills/test-design` anti-pattern each new test trips. Report the table and the Verdict line.

## Report, exactly as returned

The completion notice carried `docs/design/&lt;slug&gt;/run.json` HTML-escaped; it is unescaped to `<slug>` below. Nothing
else is changed.

| Severity | File:line | Finding | Fix |
| --- | --- | --- | --- |
| LOW | `scripts/test/land-conflict.test.mjs:161-169` (`recordMoves`, used by "a resolution survives a run-record commit" and "a nested resolution survives too") | Anti-pattern **Hand-written fixture**. `docs/design/b/run.json` is typed by hand (`{"n":1}`, `{"n":2}`), not captured from the deck's run-record writer. The code under test only reads its path and mode (`checks.mjs:101-113`), never its content, so the gap is small. | Optional. Write the record with the real run-record writer, or leave it and note why the content is irrelevant. |
| LOW | `scripts/test/sync-resume.test.mjs:54-72` ("sync is unchanged") | Anti-pattern **Hand-written fixture**, the same as the row above: `run.json` is `{}`. It is also a regression guard that passes before and after the change, since it only proves `sync` passes no `stale`. That is what behaviour 4 asks for. | None needed. |
| LOW | `scripts/test/land-conflict.test.mjs:200-221` ("a code commit still re-merges") | Mildly **Implementation-coupled**. It asserts the kept worktree's HEAD, MERGE_HEAD and midMerge state, not only the exit code and the kept dir. Behaviour 3 names that worktree state ("the kept worktree is removed and the landing re-merges"), so it is acceptable. | None. |
| LOW | `scripts/gate.mjs:128-138` | `gate.mjs` is not in S2's "Files owned". The spawn and git ceilings rise to 13680 and 12200, with a dated comment, and the numbers match the measured 13666 and 12191 plus the slack in the comment. The rise is justified by the new fixtures but is a scope deviation. | Confirm the owner accepts the edit, or move it to the gate's owning slice. |
| LOW | `scripts/sync.mjs:242-267` (`reparent`) | `ls-tree ... -- name` treats the path as a pathspec. This is safe on land's path, because `runRecordOnly` validates the slug and `stale` allows only the single `docs/design/<slug>/run.json` path. But `reparent` is generic. A future `stale` predicate that allows other paths could meet glob or directory names. | Pass the path literally (`--literal-pathspecs`, or `:(literal)`). Optional while `stale` stays the record-only predicate. |

I found no CRITICAL or HIGH issue, and I changed no file.

- **Behaviours 1-4:** each has a test, and all four pass.
- **Tests:** `node scripts/gate.mjs scripts/test/land-conflict.test.mjs scripts/test/sync-resume.test.mjs` gave 16 pass, 0 fail, and `spawns 603 (node 0, git 596, other 7)`. Bare `node --test` on the same files fails 15 of 16, including pre-existing tests, because the fixture environment is missing without the gate. I did not run `npm run test:changed`.
- **Prohibited items:** I found no stale check in `sync`, no landing with the old second parent (the new parents are `first` and `source`), and no change to the mid-merge or dirty-worktree refusals.
- **Red-before-green:** I did not reproduce it. Running the baseline needs a throwaway worktree with dependencies installed, which I was told not to set up.

Verdict: APPROVE

QA judges each row as a real defect or a false positive (L6). The implementer does not.
