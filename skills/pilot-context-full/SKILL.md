---
name: pilot-context-full
description: The pilot's hand-off when its context guard says to hand off. A step skill the pilot reads by path from pilot.md at that notice; not for any other agent.
disable-model-invocation: true
metadata:
  origin: hazzard
---

## When your own context fills

The guard advises you once and then tells you to hand off
(`hooks/context-size-guard.js` owns both numbers; nothing here restates them).
The hand-off asks nothing of the user. Two steps, in order, nothing more:

1. Bring the status table current with one `deck_status` call: every row as it
   stands, with each slice's state, branch, worktree and PR, including what is
   in flight, and `slug`, `branch`, `worktree`, `artefact`, `findings`,
   `next`, the exact next move, and `friction`: every crew row not yet sent
   and your drains.
2. Run `pilot handoff` once (Bash; `--trailer "<line>"` per trailer). It
   saves the `run.json` the deck wrote in the run folder (an old-style run's it commits in
   your worktree as `chore(<slug>): run record`), pushes the branch, posts the one
   `handoff` item for this repository from the record, and answers in one
   line. The record is the hand-off; no prose is written anywhere.

The hand-off mod then compacts this session, at most twice, or clears it, and
submits the first prompt, so stop there. Where a summary and the record differ,
the record wins. A live co-pilot survives either: send it nothing, no pause. If
the line says the mod has not reported in, tell the user to type `/clear`, the fallback, and stop. If it names a
failure, nothing was posted: fix that and run it again. A `SessionStart` lane
(`hooks/session-handoff.js`) hands the compacted or fresh session that item, the record
and every open thread of this directory by id, once: a second `/clear` is
silent, and that session's first two tool calls are a `deck_reply` on the thread saying
it holds the run, then its `deck_resolve`. A recovered notice (a run left
without a hand-off) is answered as a hand-off is, with no thread to reply on. No
prompt to paste, no relaunch. What `next` leaves out is lost.

A crew agent past its mark posts a `crew-handoff`. The deck closes a
ticketed one as its ticket moves on; `deck_resolve` a ticketless one once its
handoff arrives. On `Handoff failed` none is coming: brief a fresh agent
from its branch, only then reply, and resolve it if still open.
