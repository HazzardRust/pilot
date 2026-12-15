---
status: proposed
date: 2026-12-15
tags: [architect, gate1, gate2, qa, tickets, prompts]
supersedes: []
superseded_by: []
paths: [scripts/edge-cases.mjs, scripts/check-slices.mjs, deck/lineage.mjs, deck/gate2-evidence.mjs, deck/items.mjs, deck/tickets.mjs, deck/view/tickets.mjs, skills/edge-cases/SKILL.md, skills/ticket-making/SKILL.md, agents/pilot-architect.md, agents/pilot-qa.md, docs/design/edge-cases-in-plans/architecture.md]
---
# Every plan carries an edge-case table the deck checks, and tickets carry no size before Gate 1

We decided that every architecture artefact holds a `### 2.1 Edge cases` table inside §2, one row per case with its
spec line, category, where the feedback shows, what it says, what the user can do next, the slice and the evidence,
plus a `None found:` line for spec lines with none. One parser, `scripts/edge-cases.mjs`, is read by check-slices and
by the deck: a gate1 whose artefact at its sha has a gap is refused (amends ADR 0142, which reads the same artefact),
and QA's gate2 whose comment leaves out an `E<n>` of the signed plan is refused. The search's eight categories live in
`skills/edge-cases/SKILL.md`, read by path, so no prompt pin moves. Separately, a ticket post carries no slice count:
the architect sizes a ticket from its own read. Run `edge-cases-in-plans`, `docs/design/edge-cases-in-plans/architecture.md`.

## Context

Plans left edge cases out; the status line read one shared file when several sessions were open, and nobody listed
that case. A slice count guessed by the pilot before any read reached the architect through the ticket row and
`pilot tickets`, and pulled the plan towards it (issue #274: a 5-slice guess was 1 slice).

## Consequences

- The table needs no code to reach Gate 1: the feature PR the gate1 opens already carries all of §2.
- Plans signed before this have no table; their gate2s are not checked. A re-cut of one must add the table.
- Queued tickets show "sized at Gate 1"; sizes already stored are ignored, not migrated.
