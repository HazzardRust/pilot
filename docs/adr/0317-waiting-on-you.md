---
status: proposed
date: 2026-12-29
tags: [deck, tickets, lanes, rune]
supersedes: []
superseded_by: []
paths: [deck/waiting.mjs, deck/stop-message.mjs, deck/store-tickets.mjs, deck/lanes.mjs, deck/view/tickets.mjs, deck/ui/render-rail.mjs, hooks/session-handoff.js, agents/pilot-architect.md]
---
# A ticket that waits on the user says so, by one rule

We decided that one module, `deck/waiting.mjs`, works out which tickets wait on the user, and that what a ticket starts after is stored on it as `startsAfter`, set by `deck_ticket after`. Both decks, the cards, the lanes and the message about a stop read that module.

## Context

On 28 and 29 December 2026 the build lane stood empty for about 20 hours. Three signed tickets waited, directly or through another ticket, on the user. `waitingOn` read only blocking items, and no open walkthrough was one. What a ticket started after was prose, so the end-of-turn check kept naming a ticket that could not start.

## Decision

- It is the user's turn when a thread naming the ticket is open, no timer will close it, the last word is not the user's and not a promise, and it is not a gate already signed.
- A landed ticket with only human steps left gets no mark and is not counted: the user's answer on itm_60cb6bd88960. It keeps the words "waiting on your steps".
- A ticket waits on the user through every ticket it starts after. The reader stops at a ticket it has already seen, since a merge can close a circle that the action refused.
- Landing frees the next ticket, not closing, so human steps never hold a build. Closing without landing frees it too, and a merge passes the wait on.
- The architect sets `startsAfter` before the gate1, and the end-of-turn line says how to record a missing one.

## Rejected

- Widening `waitingOn`: it words a paused ticket, and `items.mjs` is near its line limit.
- A "starts after" line in the gate1: it reaches neither unsigned nor already signed tickets.
- Refusing a co-pilot grant on a held ticket: it would need a way round it.

## Consequences

A promise the pilot forgets hides the mark. A ticket with no `startsAfter` reads as before, so a wait nobody records is still not shown.
