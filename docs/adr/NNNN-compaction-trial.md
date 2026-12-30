---
status: proposed
date: 2026-12-30
tags: [handoff, hooks, context]
supersedes: []
superseded_by: []
paths: [deck/compact-policy.mjs, deck/run-look.mjs, deck/run-claim.mjs, hooks/handoff-mod.mjs, hooks/session-handoff.js]
---
# The pilot compacts up to twice before it clears, as a trial

We decided that at the hand-off mark the pilot's own session is compacted in place of cleared, at most twice in one
session, and then cleared. The hand-off itself is unchanged: the record is saved, the item is posted, and the session is
handed the record and told it wins over the summary. This replaces one rejected option of ADR 0211, `$.session.compact`
in place of `/clear`; its decision that a hand-off never waits on the co-pilot stands.

ADR 0211 rejected a compaction because a summary carries context forward. That is now the point: a clear loses what the
pilot knew and did not write down. The record still leads, so a poor summary cannot overrule it.

- **When it clears instead**: after two compactions, Claude Code's own among them; when the last one left more than
  100,000 tokens at the first model call; when the transcript cannot be read; below the guard's advisory mark; when the
  hand-off starts the next ticket; and when `git config pilot.compaction` is `off`.
- **A failed compaction clears at once, with the record.** A compaction's start takes a claim of its own, so the clear
  after it finds the hand-off's claim free. Giving a shared claim back was rejected: a failure between the two steps
  would clear a session into nothing. Until the compaction ends, no other session is handed the hand-off, for at most
  five minutes, so a session that dies in one does not keep it.
- **Only a compaction the hand-off asked for hands the record over.** After Claude Code's own, the last saved record can
  be hours old, and letting it win would undo newer work.
- **An older mod is never told to compact.** The plugin's folder is updated under running sessions, so the look answers
  `compact` only to a mod that passes its transcript.

It is a trial: after ten compactions one comparison with clears goes to the user, who keeps or stops it. The clears are
those from before the trial, and the reader of lost decisions can tell which side it reads; the comparison says both.

**Consequences**: a pilot session can now hold several fills, so its id no longer means one context. Compaction rests on
Claude Code's mod interface; one that refuses it falls back to a clear. The limits of two and 100,000 are guesses that
the comparison is there to test.
