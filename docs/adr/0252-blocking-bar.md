---
status: accepted
date: 2026-12-04
tags: [deck, questions, blocked]
supersedes: []
superseded_by: []
paths: [docs/design/blocking-bar/architecture.md, deck/question-shape.mjs, deck/store-items.mjs, deck/blocked-shape.mjs, agents/pilot.md]
---
# A blocking question states its bar; a blocked step defaults to Skip it

Amends ADR 0137 L4 (a blocked step no longer waits on the user) and ADR 0153 (a blocked step does not yield the lane). Blocking questions held runs overnight on answers a safe assumption would have given, and `Blocked:` steps waited on the user for steps that had stopped mattering. We decided that a stamped poster's blocking question (`author !== undefined`, so a plain main session's `""` counts) is refused by `postItem` through `barGaps` unless its body carries a line-start `Bar: <schema|trust|api|data> — <why no safe assumption>`; the refusal names the four classes and says to post it plain with `recommended`, which the deck takes at 20 minutes. The bar is a body line, not a typed field, like the gate1 `Base:`, the gate2 `Verdict:` and the question `Research:` lines, so no tool schema or pinned share changes (L1). Every stamped poster is held to it, wider than ADR 0119's pilot, architect and QA (L2). Unstamped posts pass: `hooks/lib/blocked.js`'s `Blocked:` step, the deck's own conflict question, and a hand post, which is the user's. A `Blocked:` step keeps `blocking: true`, recommends only Skip it, is taken as Skip it after 20 minutes, never yields, and is listed on the Gate 2 card (L3 to L5, A4). No other blocking question defaults, a barred one included (L6). Rejected: a `bar` enum on `deck_post` (changes the tool JSON every pin counts); the check at the tool layer (equivalent, off the pattern); checking unstamped posts (the conflict question would need a fake bar line); free-text bars (no grammar to refuse on, A2).

**Consequences**: boilerplate still passes the post check; the class makes it falsifiable, and the recount after landing reads whether the stated why held. pilot.md no longer makes a co-pilot's question blocking by role.
