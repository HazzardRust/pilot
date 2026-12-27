---
status: proposed
date: 2026-12-26
tags: [pilot, deck, record, hooks, co-pilot]
supersedes: []
superseded_by: []
paths: [deck/facts.mjs, deck/run-state.mjs, deck/run-times.mjs, hooks/run-facts.js, scripts/send-fact.mjs, docs/design/run-facts/architecture.md]
---
# Pilot's tools record a run's progress, and an end is never guessed

We decided:

- Hooks and commands post what they see happen (an agent started or stopped, a branch pushed, a part merged, a check red) to the deck, which alone writes the run record. Typed `deck_status` calls still work beside them.
- A push is read from git's own remote refs, never from the command's output.
- An agent that dies keeps its row with no stop, and the deck shows when it was last heard.
- One function turns a record into readable state, for the web deck, Rune and `pilot state`.

## Context

The co-pilot typed its progress. 28 of 43 recent runs held any agent row, and some typed times were wrong. 431 of 609 push commands were quiet, so their output says nothing.

## Consequences

- With the deck down a fact is lost and the tool still succeeds. The next push or stop looks at git again.
- ADR 0024 stands: the live roster stays in memory and is never declared. The record's rows are beside it, and read the same heartbeat stamp for last heard.

## Rejected

- *A stricter prompt*: that is what gave 28 of 43.
- *A queue on disk for a deck that is down*: a larger change for a rare gap.
- *Closing a silent agent's row after a time*: it would state an end nobody saw.
