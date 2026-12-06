---
status: accepted
date: 2026-12-06
tags: [deck, threads, fallback]
supersedes: []
superseded_by: []
paths: [docs/design/lost-reply-recovered/architecture.md, deck/items.mjs, deck/items-answer.mjs, deck/read.mjs, deck/store-runs.mjs, hooks/reply-recall.js, docs/reports/2026-12-04-lost-walkthrough-reply.md]
---
# A reply's owner must answer it after the delivery

This amends ADR 0041 L7. A user reply handed to its thread's owner was counted as answered by any later message from the pilot side, so a message written before the delivery, or by the pilot itself, hid a reply its owner never read, and the fallback never handed it to the pilot (`docs/reports/2026-12-04-lost-walkthrough-reply.md`).

We decided that a reply is answered only by a message from the owner's own kind, stamped after the reply's `deliveredAt`: `answeredBy(item, index, kind)` in `deck/items-answer.mjs`, tested by `ownersTimeUp` in `deck/store-runs.mjs` in place of the inline check. `OWNER_ANSWER_MS` and the 90 s quiet window are unchanged. Rejected: an `answers: <seq>` field on `deck_reply`, a public API change for every crew agent.

**Limit (A1)**: an owner message about something else, written after the delivery, still counts as the answer. The rule recovers a reply nobody read, not one read and ignored.

**Recount (spec 6)**, a dated snapshot of `deck.json` only (`recount.mjs` reads that file; the deck archives settled items out of it), `node docs/design/lost-reply-recovered/recount.mjs` read-only, rerun 2026-12-06: each user reply delivered to a crew kind, answered at its time-up under the old rule and the new.

```
{ "delivered": 31, "answeredOld": 7, "answeredNew": 6,
  "flips": [ "itm_41bfaf0383e7 owner=architect seq=4750" ] }
```

One reply of 31 changes from answered to overdue in `deck.json`; the pilot is handed it once the owner is quiet.

All files, read 2026-12-06 08:12 UTC (the archives hold the settled items):

| file | delivered | old | new | flips |
|---|---|---|---|---|
| `deck.json` | 37 | 7 | 6 | 1 |
| `deck.archive-2026-12.json` | 36 | 26 | 19 | 7 (incl itm_dcd13c09ca0f seq 4407) |
| `deck.archive-2026-11.json` | 128 | 57 | 36 | 21 |
| total | 201 | | | 29 |

**Consequences**: when the pilot did answer a crew thread itself, the fallback hands it the reply again.
