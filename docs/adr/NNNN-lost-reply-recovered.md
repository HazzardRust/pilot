---
status: accepted
date: 2026-12-06
tags: [deck, threads, fallback]
supersedes: []
superseded_by: []
paths: [docs/design/lost-reply-recovered/architecture.md, deck/items.mjs, deck/store-runs.mjs, docs/reports/2026-12-04-lost-walkthrough-reply.md]
---
# A reply's owner must answer it after the hand-off

This amends ADR 0041 L7. A user reply handed to its thread's owner was counted as answered by any later message from the pilot side, so a message written before the hand-off, or by the pilot itself, hid a reply its owner never read, and the fallback never handed it to the pilot (`docs/reports/2026-12-04-lost-walkthrough-reply.md`).

We decided that a reply is answered only by a message from the owner's own kind, stamped after the reply's `deliveredAt`: `answeredBy(item, index, kind)` in `deck/items.mjs`, tested by `ownersTimeUp` in `deck/store-runs.mjs` in place of the inline check. `OWNER_ANSWER_MS` and the 90 s quiet window are unchanged. Rejected: an `answers: <seq>` field on `deck_reply`, a public API change for every crew agent.

**Limit (A1)**: an owner message about something else, written after the hand-off, still counts as the answer. The rule recovers a reply nobody read, not one read and ignored.

**Recount (spec 6)**, `node docs/design/lost-reply-recovered/recount.mjs` over the live store, read-only, rerun 2026-12-06: each user reply delivered to a crew kind, answered at its time-up under the old rule and the new.

```
{ "delivered": 31, "answeredOld": 7, "answeredNew": 6,
  "flips": [ "itm_41bfaf0383e7 owner=architect seq=4750" ] }
```

One reply of 31 changes from answered to overdue; the pilot is handed it once the owner is quiet.

**Consequences**: when the pilot did answer a crew thread itself, the fallback hands it the reply again.
