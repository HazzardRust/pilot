---
status: proposed
date: 2026-12-05
tags: [deck, ticket-making, analysts]
supersedes: []
superseded_by: []
paths: [deck/question-shape.mjs, deck/store-items.mjs, skills/ticket-making/SKILL.md]
---
# A proposal opens with its question and decisions, stats after

We decided that a ticket-making proposal's body reads question line, decision lines, then the table as extra reading, and that the deck refuses a proposal whose first non-blank line is a table row or holds no `?`. This amends ADR 0143 L4 (a proposal is a flag) with the body's shape.

## Context

The opportunity analyst's proposal itm_a2f84d1cca4f (1129 chars) opened with a context line and a 16-row table, and the user could not find the ask: "just give me the high level of what the decisions are, then you can include a table for extra reading". `skills/ticket-making/SKILL.md` said only that the body names its source thread and carries one table.

## Decision

- **One shape, in ticket-making** (L1): `## The proposal` gives the order and the case reshaped as its worked example; both analyst definitions and both analysis skills point at it in one clause.
- **A pure check beside the others** (L2): `proposalShapeGaps` in `deck/question-shape.mjs`, called in `postItem` beside `questionShapeGaps`.
- **The table header stays** (L3): the analysis skills' extra columns are extra reading by order; overflow past 1200 characters goes in the first reply.
- **Every proposal, the pilot's too** (A1), **question first** (A2): line 1 holds a `?` and is not a table row.

## Rejected

- The shape written into each analyst definition: three copies drift.
- An author gate on the check: the pilot's own proposals opened the same way.
- Only "no table first": it passes the case's line 1.
- A check in the `deck_post` tool layer, or raising the 1200-character cap: either moves every agent's pinned share.

## Consequences

A proposal phrased as a statement is refused once and reposted. Whether an analyst's next proposal reads plainly is read on the live deck after landing.
