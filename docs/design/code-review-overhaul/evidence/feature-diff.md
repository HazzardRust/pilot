# The whole-feature diff, picked before any review ran on it

Spec 4, 12, L6, L7, L9. S16's implementer made this and committed it before `before-3.md` and `after-3.md`, so
the pick cannot follow the result. The earlier pairs (`before.md`/`after.md`, `before-2.md`/`after-2.md`,
`after-l9.md`, `after-2-l9.md`) stand as recorded.

## The rule

1. A past whole feature merged onto the pilot branch in this repository (`Merge feat/<slug> into
   hazzardrust-pilot`), with 2 or more `feat(<slug>): S<n>` slice commits.
2. One or more later fix commits name its bugs in their subject or body, and each defect sits in the feature
   diff's own lines.
3. At most 1500 changed lines outside `docs/`.
4. Not thread-transfer S2, and not the second frozen diff (land-again-kept is left out entirely).

"Feature tip" is the point step 7 of `skills/pilot-concluding/SKILL.md` reviews: the feature branch after its
last slice is integrated and before its first fix commit. That is the diff the bug-finder sweep is briefed on.
A scan of every `fix(<slug>)` commit since 2026-11-20 found none landing after its own feature's merge. So the
fixes that name a feature's bugs are its own fix commits after the last slice, and the tip is the commit
before them.

## The pick

| | |
| --- | --- |
| Feature | `resume-handed-needs`, merged by `a88ebd91` Merge feat/resume-handed-needs into hazzardrust-pilot |
| Slices | 4: S2 `62708bcc`, S1 `24bbe9e1`, S3 `1fb6e4d1`, S4 `6f2da491` |
| Base | `176be973` Merge feat/stoppers-reasons into hazzardrust-pilot (the merge base, and the pilot tip that `d1b89025` merged into the feature) |
| Feature tip | `81be5108` chore(resume-handed-needs): run record (after S4; the next commit, `78bdede9`, is the first fix) |
| Frozen diff | `git diff 176be973...81be5108` |
| Size outside `docs/` | 22 files, +668 -52 (720 changed lines) |
| Spec | `docs/design/resume-handed-needs/architecture.md` and `slices/S1.md`-`S4.md` at `81be5108` |

## Fix commits after the tip

| Commit | Subject | Names a defect in the diff |
| --- | --- | --- |
| `78bdede9` | fix(resume-handed-needs): a thread the fallback took is not also left out | yes, D1 |
| `e4cafa07` | fix(resume-handed-needs): the start keeps a digest header as the deck cut it | yes, D2 |
| `1998f263` | fix(resume-handed-needs): a claimed hand-off no longer silences what is owed | D3, D4, on context lines (below) |
| `fc43fe61` | fix(resume-handed-needs): left out excludes taken threads by id, without re-windowing | no. It fixes `78bdede9`'s own fix ("Review of 78bdede9") |
| `120efdf2` | fix(resume-handed-needs): an idle hand-off with only a held thread promises none | no. Its cause is `a7e82e91`, a refactor after the tip ("after a7e82e91 left them out of its rows") |

## The known defects, in the diff's own lines

| # | File:line at `81be5108` | Defect | Named in |
| --- | --- | --- | --- |
| D1 | `deck/server-tools.mjs:424`, `:454` (added) | The full `deck_read` computes `leftOut` from `openWindow(items, limit)` before the owner fallback's taken threads join the answer. A taken thread is then both returned in `items` and named in `leftOut`. | `78bdede9`: "The full deck_read computed leftOut before the owner fallback's taken threads joined the answer, so a taken thread was both shown and named left out (S2-ts-2)." |
| D2 | `hooks/lib/start-digest.js:14` (new file) | `MAX_HEAD = 200` re-cuts a digest header at 200 UTF-16 units. The deck already cut it at 200 characters, so the hook splits an astral character and drops the ellipsis. The said and gist bounds beside it are doubled. | `e4cafa07`: "the hook re-cut it at 200 UTF-16 units, splitting an astral character and dropping the ellipsis. Bounded at 2 * 200 like the said and gist lines." |

## Named by a fix, on lines the diff leaves as context

The rule asks for defects in the diff's own lines, and D1 and D2 meet it. The two below are listed so QA can
score a row that names them. On each, the faulty line is unchanged context, and the code it bypasses is the
diff's.

| # | File:line at `81be5108` | Defect | Named in |
| --- | --- | --- | --- |
| D3 | `hooks/session-handoff.js:590` (context), bypassing the added owed/digest/lane wrapping at `:577-579` and `:599` | A start that finds its hand-off already claimed returns `null` before the owed, digest and lane blocks this feature adds, so a held reply goes unsaid (spec 1). | `1998f263`: "returned null before the owed, digest and lane blocks, so a held reply went unsaid" |
| D4 | `hooks/session-handoff.js:507` (context) inside `openThreadKeys`, changed at `:503-509` | The fallback open-thread list keeps any string id, where the served list keeps only ids of a ticket id's shape. | `1998f263`: "The fallback open-thread list keeps only ids of a ticket id's shape, as the served one does (sec-2b)." |

A row in either review that names D1-D4 is a hit on a known defect. QA judges every row (L6), including rows
outside this list.

## How both runs are made

| | Before | After |
| --- | --- | --- |
| Reviewers | installed 0.9.19 `pilot:typescript-reviewer` | the feature branch's `pilot:typescript-reviewer`, plus one `pilot:bug-finder` briefed as step 7 of `skills/pilot-concluding/SKILL.md` now says, with one validator per CRITICAL or HIGH row (cap 3) |
| Hosting | spawned from S16's implementer session | a `claude -p --plugin-dir C:/Users/jrylk/Projects/pilot-code-review-overhaul-s16` session, so the real types load with their preloads |
| Where | a detached throwaway worktree at `81be5108` (`pilot-cro-s16-frozen3`), with `npm ci` run beforehand | the same |
| Brief | one language-reviewer brief, word for word in both, given in each file | |
| Runs | one each | one each |

The slice files' `Reviewers:` lines also name `pilot:security-reviewer`. As on the earlier diffs, it is left out
of both runs, so the pair compares one reviewer setup with the other.
