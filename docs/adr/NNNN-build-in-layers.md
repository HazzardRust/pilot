---
status: proposed
date: 2026-12-24
tags: [pilot, planning, slices, layers, gate]
supersedes: []
superseded_by: []
paths: [scripts/plan-size.mjs, scripts/check-slices.mjs, skills/vertical-slicing/SKILL.md, deck/items.mjs, deck/run-compare.mjs, docs/design/build-in-layers/architecture.md]
---
# One agent builds the whole piece, and a split says why

We decided:

- A plan is one **layer**, built whole by one agent. It is split only when it is too big for one agent, when parts need not agree, or when a risky part is proven first, and each part names its reason.
- When layers must agree, what they share is built first. Two layers built at once share no file and may be joined afterwards.
- A layer that outgrows its agent is finished by a fresh one on the same branch, not cut again.
- Every Gate 1 states its expected size in changed lines, and its layers and slices. At most 300 lines skips QA. This replaces ADR 0168's count of 2 slices, which would send every one-layer plan past QA; a plan signed without a size keeps the count.
- The deck names a plan's parts for what they are. Small parts that serve layers are slices.
- `S<n>` stays the id of both.

## Context

Slices were cut thin for models that lost their way in larger work. In a test on one screen, six agents wrote 2.3 times the tokens of one, and the result was no different to the user or in 47 checked functions. It shows a cost, and proves nothing on quality.

## Consequences

- About 800 lines is where a layer counts as too big. That is a guess from few cases, and the first 5 layer-built features are compared with past ones to correct it. The user decides on slices from those figures.
- Work that grows past its estimate still skips QA.
- Amends ADR 0062, since a size is now lines as well as a count, and ADR 0037's cap of 60 lines for a slice file, now 120.
- An old plan that is cut again needs the size line and its reasons.

## Rejected

- *Two rule sets, one for layers and one for slices*: every reader would need to know which applies.
- *A second id for layers*: every parser of `S<n>` would need it.
- *A new Gate 1 field for the size*: its schema would cost every call.
