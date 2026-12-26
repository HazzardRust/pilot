---
name: pilot-context-full
description: The pilot's hand-off when its context guard says to hand off. A step skill the pilot reads by path from pilot.md at that notice; not for any other agent.
disable-model-invocation: true
metadata:
  origin: hazzard
---

## When your own context fills

The record is the hand-off, and what its `next` leaves out is lost. Ask the user nothing. Two calls, then stop:

1. `deck_status` with every row as it stands (state, branch, worktree, PR), `slug`, `branch`, `worktree`,
   `artefact`, `findings`, `next` (the exact next move) and `friction`, your drains included.
2. `pilot handoff` once (`--trailer "<line>"` per trailer). If it names a failure, nothing was posted: fix that and run
   it again. If it says the mod has not reported in, tell the user to type `/clear`.

A live co-pilot survives the clear: send it nothing. The fresh session is handed the record and every open
thread; it replies on the handoff thread that it holds the run, then resolves it. A recovered notice has no
thread to answer.

A crew agent past its mark posts a `crew-handoff`; `deck_resolve` one with no ticket once its handoff arrives. On
`Handoff failed` none is coming: brief a fresh agent from its branch, then reply, and resolve it if still open.
