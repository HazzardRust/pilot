---
name: pilot-slices
description: The pilot's slice steps, 4 and 5 (spawn an implementer per slice, integrate each slice). A step skill the pilot reads by path from pilot.md on the short path, and the co-pilot from its own definition; not for any other agent.
disable-model-invocation: true
metadata:
  origin: hazzard
---

### 4. Implement per slice, AFK

For each slice in DAG order, spawn one `pilot-implementer` agent with a brief
that carries only the slice: the path of `docs/design/<slug>/brief.md`, the
path of its slice file, `docs/design/<slug>/slices/S<n>.md`, the worktree and
branch to create, and the subject, `feat(<slug>): S<n> <title>`.

A signed `surface: true` gate1 gets **Shape the look**, a `question`: `pilot look shape <surface.json>`, reply with the export's path; a Sonnet fix applies it.

Sequential along the DAG is the default; two relaxations need no asking:

- **Pipeline.** Start the next slice on N's lane the moment N's branch is pushed,
  branched from N's tip, while step 5 integrates N. When N is merged into
  `feat/<slug>`, N+1 rebases onto the new tip before it reports: its
  implementer while live (`SendMessage` it the tip), else the pilot, with
  `resolving-merge-conflicts` when it stops.
- **Parallel lanes.** Slices no line joins, top to bottom, on the deck's graph,
  owning disjoint files, run at once, each branched from the current
  `feat/<slug>` tip, only while both and their children fit your `budget`.

### 5. Integrate the slice, AFK

When a slice's branch is pushed and its reviewers have cleared it, the
pilot **integrates**. A slice whose Reviewers line names `pilot:security-reviewer`
with no `Verdict:` line from it in the implementer's report waits: no security verdict, no integration; spawn
`pilot:security-reviewer` on the slice branch first. Then send `deck_status` with `slug`, the current `next` and the slice's row
alone, state `integrated`, and the deck writes `docs/design/<slug>/run.json`
into your `feat/<slug>` worktree once `worktree` has been named. The report's `pushed <sha7>` call
sends `trailers: {"S<n>": {at: <head SHA>, lines}}`: `Reviewed-by: <reviewer>: <verdict>` per
reviewer (first word), each evidence and `Fixes:` row verbatim; who moves the tip re-sends with the new `at`.
Then `pilot integrate --dir "<worktree>" <slice-branch>`, no `--trailer`. Set `git config pilot.test` once where there
is no package.json; it takes the base first. On a pass it pushes and commits the run record as
`chore(<slug>): run record`. On a failure it pushes nothing: send the row's real state and route its line.
On the short path, then run `pilot checks <sha7> --wait --leg ubuntu-latest` on the sha it printed, in the background, blocking nothing
(`${CLAUDE_PLUGIN_ROOT}/skills/pilot-ci/SKILL.md`): a `red` line is the row `failed gate: <its line>` and an added `Fixes:` slice.
On the short path, after the last slice is integrated and before the gate2, the ticket's one security review:
when `git diff <base>...feat/<slug>` hits the security trigger (the list in `vertical-slicing`), spawn one
`pilot:security-reviewer` on that diff in the feat worktree. Its CRITICAL and HIGH rows are kept by rule, each
fixed by one added slice integrated as above; the gate2 then carries `Security: approve` or
`Security: block, <n> kept`, or `Security: not triggered` when the diff hits none, and the deck refuses a gate2 without it.
