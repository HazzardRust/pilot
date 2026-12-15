---
status: proposed
date: 2026-12-14
tags: [deck, lanes, co-pilot, successor, blocking, paused-no-successor]
supersedes: []
superseded_by: []
paths: [deck/crew-handoff.mjs, deck/lanes.mjs, docs/design/paused-no-successor/architecture.md]
---
# A ticket a blocking question holds is owed no successor

When a co-pilot paused itself on a ticket an open blocking question held, the deck kept asking for a successor
co-pilot on it: the Stop hook's `is released` refusal, `successor <T>` in the lane line and the release answer, a
`successor owed` row and the crew-wait nag. A successor had nothing it was allowed to do, so the pilot spawned one,
released it, and was asked again, until the deck's 20-minute yield turned the ticket green and paused. We decided that
every successor ask passes the same blocker check as the `next` pick.

## Decision

- **L1** One predicate, `successorDue(items, ticketId, repo)` in `deck/crew-handoff.mjs`: an open yellow ticket of
  `repo` with no unanswered blocking item. `lanesFrom`'s successor and `successorOwedOf` (so the owed row and
  `crewWaitOf`) both read it. Rejected: a blocker check at each site, since two copies of a rule drift apart; a
  predicate in `deck/items.mjs`, which is at its 800-line cap.
- **L2** Blocked means `unansweredBlockers` is non-empty: an open blocking question or walkthrough with no user
  message on it. A user message counts as answered, as `runnableYellowOf` and `yieldsDue` already count it. Rejected:
  open-only, which would keep the ticket waiting on a pilot that has not yet closed an answered question.
- **L3** `skipReasonOf` names `blocked on <Q>` before `orphaned`, so the co-pilot lane reads
  `none runnable: <T> blocked on <Q>` and `pilot wait`'s blocked list carries `<T> on <Q>`. Rejected: a
  successor-only branch, which would leave `orphaned` on the line and the question unnamed.
- With nothing held, no successor and nothing runnable, the yellow clause the `release`, `co-pilot` and `need`
  answers end with reads `Yellow: empty, blocked: <blocked list>`.

## Assumed

- **A1** `deck_ticket co-pilot` on a blocked ticket stays unrefused (default taken, user answer on itm_c1c9ca869ec9).
  Trade: a pilot granting one by hand spends one spawn before the 20-minute yield. Rejected: a refusal in
  `setCoPilot` with a Continue-switch exemption, about 20 lines and a new refusal path.

## Consequences

- No hook changes: `hooks/stop-gate.js` echoes `lanes.refusal`, and `hooks/session-handoff.js` already accepts the
  `blocked on` line.
- Once the user answers on the question, the next stop asks for the successor again, the owed row returns and the
  crew wait fires once.
- The pilot's own paused rule (`agents/pilot.md`) still releases and grants unconditionally until it reads the
  `blocked:` clause; that is a separate change.

## Revisit when

- A successor is found to have work it may do while its ticket's question is unanswered (a fix that does not depend
  on the answer): the blocker rule would then be too strict.
- Grants on blocked tickets by hand show up in the deck trace often enough to price A1's refusal.
