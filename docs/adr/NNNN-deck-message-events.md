---
status: proposed
date: 2026-12-23
tags: [deck, hooks, wait, landing]
supersedes: []
superseded_by: []
paths: [hooks/lib/deck-events.js, deck/store-stage.mjs, deck/store-items.mjs, deck/items.mjs, hooks/inbox-alert.js, hooks/lib/deck.js, deck/wait.mjs, docs/design/deck-message-events/architecture.md]
---
# A deck message names its event, and one rule reads it

We decided that every message the deck writes stores the event it reports, and that one table turns the event into the
thread state, the hook notice and the `pilot wait` line. Run `deck-message-events`. This amends ADR 0111: its line that
"wakes no session" now covers every event that asks for nothing, not only a landing's progress.

## Context

The label was chosen by who wrote the message, in three copies of one rule. On a copy of the store, 788 of 1614 deck
lines read "landing ended short" and 98 were. 443 that asked for nothing had each woken the pilot.

## Decision

- **L1** A message stores `event`, and `deckLine` refuses a missing or unknown one.
- **L2** `hooks/lib/deck-events.js` holds the table and the rule. It is CommonJS, so the hooks `require` what `deck/`
  imports.
- **L3** No stored line is rewritten. One with no event is read by what it carries: `default: true`, the report-due
  text, a question it is on, or a gate2 whose landing was refused. Any other reads `deck note`.
- **L4** A message that asks for nothing is stored in ADR 0111's quiet shape: `from: 'pilot'`, `author: 'deck'`, no `seq`.
- **L5** A read that decides who is waiting reads past quiet messages, so one never answers or hides a user's reply.
  One exception (assumed: taken on the default, itm_2c93859676c8): a landing's progress line still answers the Sign off or the short landing
  before it, because it is the deck acting on them. After a typed reply it is read past like the rest.
  Two things stay as they were: after a typed reply, then a short landing, then the retry's progress line, the reply
  reads as answered; and the progress line also answers any other deck line before it, such as the press's `lane freed`.

Drift after a landing asks the pilot to merge and replan, so it still wakes.

## Rejected

- Reading the event from the text: a new writer would silently miss its pattern.
- An ES module the hooks cannot `require`, or two copies held together by a parity test.
- Rewriting the stored lines: the store is the user's record, and the old lines can be read without it.
- `from: 'deck'` with no `seq`: a third shape every `from` check would have to learn.

## Consequences

A new writer adds its event and labels to the table before it can store a line.
