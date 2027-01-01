---
status: proposed
date: 2026-12-23
tags: [opportunity-analysis, problem-analysis, ticket-making, deck]
supersedes: []
superseded_by: []
paths: [deck/question-shape.mjs, deck/store-items.mjs, skills/ticket-making/SKILL.md, skills/opportunity-analysis/SKILL.md, skills/problem-analysis/SKILL.md, agents/pilot-opportunity-analyst.md, agents/pilot-problem-analyst.md, skills/pilot-problems/SKILL.md]
---
# An analyst's proposal shows a redesign beside the cheapest fix

We decided that every proposal from an analyst carries, per cause, a `Cheapest:` line and a `Redesign:` line reading "handles X like this instead of that", each with before, after and cost, and that the deck refuses one without the pair. This amends ADR 0248 L5 and ADR 0258's body shape.

## Context

The user asked for "real restructures and re-engineering not just 'lets cut down on X'". 0 of the 29 stored analyst proposals offered one in those terms; ranking by value over cost put the cheap trim first and the redesign at `later` or `never`.

## Decision

- Candidates are labelled `trim`, `repair` or `redesign`; doing less of the same is never a redesign.
- The best scored redesign is tried once on a copy, at most 30 minutes, before it is offered; otherwise the line says `not tried` and why.
- `none fits` is accepted only with the shape looked at and the fact it fails on.
- The opportunity analyst is "the non-linear thinker": per cause it looks first for the shape that would make the problem impossible, then along the current design. The problem analyst is not.
- The check is `proposalShapeGaps`, for proposals whose hook-stamped author is an analyst; its refusal holds a sample pair.
- The problem analyst scores a redesign but tries none, since self-right ends its proposals. A repair that scores best lands and ends the case. A trim that scores best lands too, and its case still goes to the opportunity analyst when a redesign meets the MUSTs, as `case: … · self-right <right id>`.

## Rejected

- A test on the methods' wording: ADR 0180.
- A trial in both analyses: the same redesign built twice.
- Always queueing the redesign on Yes: bigger runs where a small fix does the same job.

## Consequences

The deck sees that a shape, a reason and a label are named, not that they are true, and cannot count causes. With 3 or more causes the table moves to the first reply. A call that bypasses the author hook skips the check.
