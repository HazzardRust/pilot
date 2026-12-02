---
status: proposed
date: 2026-12-01
tags: [handoff, mods, hooks, deck]
supersedes: []
superseded_by: []
paths: [deck/run-look.mjs, hooks/handoff-mod.mjs, hooks/lib/deck.js, hooks/inbox-alert.js, hooks/stop-gate.js, docs/design/handoff-mod-reasons/architecture.md]
---
# A hand-off that does not clear says why, and one slow deck read is not a dead deck

We decided that every hand-off the look declines to clear leaves one `mod: no clear <pid> (<why>)` line in `wrapper.log`, that a look the mod cannot read is reported by a second look, and that a single timed-out deck read in a hook is slow, not down.

## Context

Two hand-offs were posted and their sessions were not cleared, and `wrapper.log` held no `mod:` line for either. The look's `turn` answered `none` six ways, none of them logged, and turned a deck that did not answer into one more silent `none`. The mod turned a look that failed into `null`, also silently. The mod may import nothing of Node's (ADR 0183), so it cannot write a log line itself. Separately, the hooks called the deck down on the first request that hit the 1.5 s timeout, while the deck was measured taking 2 to 11 s to answer `/health` during the design.

## Decision

- **L1 Logged from the look, never the mod.** The mod reports a failed look by running the look's `failed` op with a fixed `--op` and `--why` literal (`exited`, `unparsed`, `threw`); the look writes `mod: look failed <op> (<why>)`. A failed `failed` look runs nothing more. Rejected: a host log API, which does not exist here.
- **L2 Only one-shot ops log a failed look** (`turn`, `cleared`). `wake` polls every 30 s and would flood the log. Rejected: every op.
- **L3 The slow count is a claim file** `<session>-deck-slow`, taken on the first slow read and dropped on any answer, shared by both hooks through `deckDown`. Rejected: a health re-probe in the hook, which adds up to 1.5 s to a tool call and meets the same stall.
- **L4 Only a timeout is slow.** `deck.js` marks it `code: 'ETIMEDOUT'`, the code Node uses. Anything else is down at once, as before. Rejected: treating every failure as slow, which would hide a dead port.

"This session posted no hand-off" is logged only when another session wrote a posted stamp under 60 minutes ago, naming both pids (assumed A1 of the design): logged on every turn it would bury the one line that explains a missed clear.

## Consequences

- The next hand-off that is posted and does not clear names its reason in `wrapper.log`, including a deck read that timed out, with its elapsed milliseconds.
- The mod's argv still carries only literals and checked ids (ADR 0183 A4).
- The cause of the two failed hand-offs stays open; this decision makes the next one explain itself.
