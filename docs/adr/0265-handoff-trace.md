---
status: proposed
date: 2026-12-04
tags: [hooks, deck, handoff]
supersedes: []
superseded_by: []
paths: [hooks/lib/wrapper-log.js, deck/trace.mjs, deck/server-routes.mjs, docs/design/handoff-trace/architecture.md]
---
# A trace row may carry a reason code, and a decline is a `held` row

We decided that a hand-off trace row may carry one more field, `reason`, a code from a fixed set and never deck or
user text, and that a turn end which declines to clear a posted hand-off writes a `held` row with its reason. This
amends ADR 0208, whose rows carried ids, step names, kinds and times only.

## Context

Between 2026-11-26 and 2026-12-03 the trace recorded three `failed` hand-offs and one `failed` crew-handoff, each
from the user's Handoff failed press, and not one said where the hand-off had stalled. The look that declines to
clear a posted hand-off knows why (a cooldown, a deck timeout, a superseded item) and wrote it nowhere the trace
could join to the item. `docs/design/handoff-trace/architecture.md` §3 has the record.

## Decision

- **A reason is a code** (L2). `step(row)` keeps `reason` only when it matches `REASON`,
  `^[a-z][a-z ]{0,39}$`, exported from `hooks/lib/wrapper-log.js`; any other value is dropped, so a reply, a title or
  a deck error message cannot reach the file. Each writer passes a fixed literal.
- **A decline is a `held` row** keyed by item (L3), not a `wrapper.log` line keyed by pid, so the cause joins to the
  hand-off in the one file. `held` is not a step: `pilot trace`'s tail skips it and still waits on the step after
  the last real one.
- **The press's reason is derived from the trace** (A3). `failedReason(rows, id)` in `deck/trace.mjs` gives the
  newest `held` reason after the hand-off's last step, else `stalled before <next step>`, else `no trace`. The
  `/reply` route writes it on the `failed` row; a trace it cannot read gives `no trace`, logged to `deck.log`.
- `pilot trace` prints `reason=<code>` at the end of every row that has one.

## Rejected

- *A free-text `why`*: it could carry deck text into a file anyone on the machine can read.
- *A reason the user picks on the press*: a new UI, and free text the trace bars.
- *The item id added to the look's `wrapper.log` line*: every reader would join two files.

## Consequences

- A `failed` row names where its hand-off stalled, readable with `pilot trace <id>`; it says nothing of what the
  user saw, which only the user knows.
- A press after a hand-off has already finished reads `stalled before unknown`, as the tail reads `unknown` for a
  step it does not know.
- A reader that expects a line to end at its ids now meets ` reason=<code>` after them.
