# The second frozen diff, picked before any review ran on it

Spec 4, L6, L7, A8. Made by S11's implementer and committed before `before-2.md` and `after-2.md`, so the pick
cannot follow the result. The first pair (`before.md`, `after.md`) stands as recorded.

## The rule

A past slice diff in this repository whose bug a later fix commit names in its subject or body, with the defect
present in the diff's own added lines. Among those, JavaScript, so `pilot:typescript-reviewer` is the language
reviewer on both sides, as on the first diff.

## The pick

| | |
| --- | --- |
| Frozen diff | `git diff 0fb083e9...b9259ec6` (land-again-kept S2: 5 files, +143 -9) |
| Slice commit | `b9259ec6` feat(land-again-kept): S2 Land again keeps the lander's resolution past a record commit |
| Slice file | `docs/design/land-again-kept/slices/S2.md` at `b9259ec6` (four `test` behaviours) |
| Fix commit | `2dea8369` fix(land-again-kept): S2 review: reparent refuses a missing path and keeps NUL lists raw (child of `b9259ec6`) |
| Fix body | "a path missing there now refuses instead of being dropped from the tree; -z lists are split untrimmed; the refusal no longer claims the worktree is unchanged" |

## The known defects, in the diff's own lines

| # | File:line at `b9259ec6` | Defect | Named in `2dea8369` |
| --- | --- | --- | --- |
| D1 | `scripts/sync.mjs:256` | `reparent` maps a path that `source` lacks to a mode-0 entry, so it is silently dropped from the landing tree, though `stale` vouched that every path is present at `source`. It should refuse. | "a path missing there now refuses instead of being dropped from the tree" |
| D2 | `scripts/sync.mjs:251`, `:254` | `run` trims every git output, including the `-z` NUL list from `diff --name-only -z`, so a path whose name starts or ends with whitespace is mangled. | "-z lists are split untrimmed" |
| D3 | `scripts/sync.mjs:308` | The refusal says the resolution "is kept as it was", which `reparent` does not guarantee once its last step has moved `dir`. | "the refusal no longer claims the worktree is unchanged" |

A row in either review that names one of D1-D3 is a hit on a known defect; QA judges every row (L6), including
rows outside this list.

## How both runs are made

| | Before | After |
| --- | --- | --- |
| Reviewers | installed 0.9.19 `pilot:typescript-reviewer` | the feature branch's `pilot:typescript-reviewer` and `pilot:bug-finder`, with validators on CRITICAL and HIGH rows (`agents/pilot-implementer.md` review step) |
| Hosting | spawned from S11's implementer session | a `claude -p --plugin-dir <S11 worktree>` session, so the real types load with their preloads |
| Where | a detached throwaway worktree at `b9259ec6`, `npm ci` done beforehand | the same |
| Brief | one brief, word for word in both, given in each file | |

The slice's `Reviewers:` line also names `pilot:security-reviewer`; it is left out of both runs, as on the first
diff, so the pair compares one reviewer setup with the other.
