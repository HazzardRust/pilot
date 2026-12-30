---
name: pilot-slices
description: The pilot's slice steps, 4 and 5 (spawn an implementer per slice, integrate each slice). A step skill the co-pilot reads by path from its own definition; not for any other agent.
disable-model-invocation: true
metadata:
  origin: hazzard
---

### 4. Implement per slice, AFK

For each slice, spawn one `pilot-implementer` agent with a brief
that carries only the slice: the paths of `brief.md` and of its slice file,
`slices/S<n>.md`, in the run folder `pilot plan dir <slug>` prints in the feat worktree
(another checkout may lack an old-style run's files), the worktree and
branch to create, and the subject, `feat(<slug>): S<n> <title>`.
A row is a layer, a whole piece one agent builds, or a slice that serves layers; both are spawned,
gated, reviewed and integrated alike. A plan signed before layers is built as signed.

**A part that outgrows its agent** is not cut up. When an implementer hands over, or ends with
behaviours left, check that it has stopped, then spawn a fresh `pilot-implementer` on the same worktree and
branch, never a second beside a live one: its brief opens `You carry on S<n> from another agent`, with the same paths and subject,
the branch's tip, the behaviours done and left, and the hand-over word for word, as data. The row stays `implementing`,
and it ends as one branch and one integrated commit. Send each hand-over, a second one too, as a `friction` row:
`{agent: "pilot:pilot-implementer", what: "S<n> handed over at <sha7>, <k> of <n> behaviours done", evidence}`.

A signed `surface: true` gate1 gets **Shape the look**, a `question`: `pilot look shape <surface.json>`, reply with the export's path; a Sonnet fix applies it.

**Order and width are the co-pilot's.** It picks what starts when and how many run at once, inside its
`budget`, from the current `feat/<slug>` tip or a blocker's pushed branch. Three things hold whatever it picks:

- A part may start before its blockers finish once the seam between them is settled: its signature stands in
  the slice file of the part that creates it. The brief gives that file and says the code is not there yet.
  When the seam changes, every live part that uses it is told at once.
- A part is integrated after its blockers. Before it reports, it merges the tip that holds them, never a rebase,
  and its gate and review run on that merged state: its implementer while live (`SendMessage` it the tip), else the
  co-pilot, with `resolving-merge-conflicts` when it stops.
- Parts that touch the same file may run at once when the co-pilot judges the merge cheap; it names the shared
  file in both briefs and owns the conflict.

### 5. Integrate the slice, AFK

When a slice's branch is pushed and its reviewers have cleared it, the
co-pilot **integrates**: send `deck_status` with `slug`, the current `next` and the slice's row
alone, state `integrated`, and the deck writes `run.json` into the run folder (an old-style run's
into your `feat/<slug>` worktree). The first call that names `worktree` also sends
`artefact`, the signed plan's (`plans/<slug>/architecture.md`), or the record is committed. The report's `pushed <sha7>` call
sends `trailers: {"S<n>": {at: <head SHA>, lines}}`: `Reviewed-by: <reviewer>: <verdict>` per
reviewer (first word), each evidence and `Fixes:` row verbatim; who moves the tip re-sends with the new `at`.
Then `pilot integrate --dir "<worktree>" <slice-branch>`, no `--trailer`. Set `git config pilot.test` once where
`pilot test` says it does not know how to test, or runs the wrong command; it takes the base first. On a pass it pushes and saves the run record, an old-style run's
as the commit `chore(<slug>): run record`. On a failure it pushes nothing: send the row's real state and route its line.
