---
status: proposed
date: 2026-12-08
tags: [deck, handoff, threads, pilot]
supersedes: []
superseded_by: []
paths: [deck/owed.mjs, deck/read.mjs, deck/digest.mjs, deck/record-answer.mjs, hooks/session-handoff.js, hooks/lib/start-digest.js, scripts/handoff.mjs, agents/pilot.md, docs/design/resume-handed-needs/architecture.md]
---
# A resuming pilot is handed the replies the last session held

We decided that a user reply handed to a pilot session that then ended unanswered is *held*: the daemon serves it in
`/api/record`'s `owed`, a hand-off carries it with the user's words quoted, and the next session's first turn reads it
by id. This amends ADR 0144, which listed only chat and user threads.

## Context

The start was cut (45c48ef2, d4dade1e), so a resuming pilot reads only what its first turn names. A reply a session's
`deck_read` had taken reads `the pilot has it` (`deck/items.mjs` `threadState`), was not owed (ADR 0144 takes chat and
user threads only) and was not in the first-turn read list, so nothing handed it on. The loss, sized from the live store
on 2026-12-08 with `node docs/design/resume-handed-needs/recount.mjs ~/.claude/pilot/deck.json`:

```
delivered 397
unansweredOpen 0
unansweredClosed 89
```

Of 397 user replies delivered to the pilot, 89 on threads now closed had no later pilot message; none is open today.

## Decision

- **L2**: a held reply is `threadState === 'the pilot has it'` on an open, non-record thread of the repository; chat and
  user threads keep `unanswered`. Rejected: an `answeredBy` field, since nothing follows the last message and it adds
  nothing.
- **L3**: `held` never refuses a hand-off, so a pilot whose context is full can still hand off, and it stays out of the
  hand-off item: the next start's owed block quotes it, and the pilot's first turn reads every thread reading
  `the pilot has it` by id. Rejected: refusing like `unanswered`; a quoted row in the item body (assumed: deck default,
  itm_c5e9575923dc).
- **L4**: the user's words are quoted, never collapsed: JSON-quoted inside the owed fence, at most 1200 characters
  (`BODY_CLIP`), then `[…clipped, read <id>]`. Rejected: ADR 0144's 120-character one-liner.
- **L5**: the daemon computes held, the digests and the open list and serves them on `/api/record`; the SessionStart
  hook only renders them, as ADR 0144 has it. Rejected: the hook deriving them.
- **L6**: `leftOut` counts the non-report open threads past the read's limit, with at most 20 ids; reports past
  `REPORT_CAP` are records and are not counted.

## Consequences

- After a `/clear`, the next session is told the reply the last one took, in the user's words, and reads its thread
  before acting.
- A quiet deck (nothing owed, held or digested, at most 20 open) hands a resuming session no more start text than
  before; the first-turn list grew by one state, 18 characters of `agents/pilot.md`.
- `OWED_WHY` and the hook's copy of it carry one more word, `held`.
