---
status: proposed
date: 2026-12-30
tags: [deck, reminders, tickets, problem-analyst]
supersedes: []
superseded_by: []
paths: [deck/reminders.mjs, deck/items.mjs, deck/store-items.mjs, deck/store-steps.mjs, deck/daemon.mjs, hooks/lib/deck-events.js, skills/pilot-problems/SKILL.md, agents/pilot-problem-analyst.md]
---
# Pilot can set itself a reminder, in two ways only

We decided that a reminder is a deck thread only the deck writes, that it comes due after a number of days or of finished tickets, and that only two things make one: a follow-up line on a final sign-off the user signs, and a check after every 6 finished tickets.

## Context

A finished ticket left nothing behind that looked back at it, so something it broke was found only when the user met it. The user asked for a way for the system to set itself reminders, and to keep it limited, since they expected friction.

## Decision

- "When" is days or finished tickets, nothing else.
- A due reminder wakes the pilot, which has it checked or skips it with a one-line reason. The problem analyst does the check.
- One module, `deck/reminders.mjs`, holds the follow-up's grammar, the count and the due rule. The count is taken as a ticket's closing report is posted.
- One reminder is due at a time per repository, and no agent can post one, so a check cannot make another.
- No agent wakes in quiet moments: the user dropped that part.

## Rejected

- Dates, times and conditions as "when": the user named days and tickets.
- A table of its own: it would need its own thread, list, cancel and archive.
- The deck starting the analyst itself: no one would judge whether the check is worth its cost.
- A new agent for the check: the problem analyst already ends in a small fix or a proposal.
- The pilot setting reminders of its own: the user agreed to two sources.

## Consequences

A reminder that comes due with no pilot session waits for the next one. One the pilot never answers holds back the next in that repository until it is closed. Every 6 finished tickets cost a judgement, and sometimes a check, that may find nothing.
