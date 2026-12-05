---
status: accepted
date: 2026-12-05
tags: [deck, gates]
supersedes: [0029]
superseded_by: []
paths: [docs/design/gate1-over-plain-questions/architecture.md, deck/gate-holds.mjs, deck/store-core.mjs, deck/store-items.mjs, agents/pilot.md, agents/pilot-architect.md]
---
# A plain question holds Gate 1's press, not its post

ADR 0029 made the daemon refuse a `gate1` or `signoff` post while any question in its directory was open. A plain question closes on its default after 20 minutes, so the pilot and the architect idled on that timer and posted within a minute of the close: in 88 of 182 timer windows the gate step came within 5 minutes of it (`docs/design/gate1-over-plain-questions/architecture.md` §1). We decided that the agreement waits, not the post (L2, L3, L5): one pure seam, `gateHolds(items, { kind, repo, ticket }) → { post, press }` in `deck/gate-holds.mjs`, says which questions hold each gate. For a gate1 or signoff the post set is the open blocking questions only, and the press set is what ADR 0029's post set was (gate1: its ticket's and every unticketed open question in the directory; signoff: every open question there). The Sign off press and the signed close are refused, naming each id, while a question in the press set is open, so no plan is written over one; the card lists them with their defaults. The pilot's handover and the architect's verdict step wait on blocking questions only; a verdict on an A‹n› whose plain question is still open reads `stands — assumed: <default>, <id> open` in the unchanged verdict grammar (L7), and an override answered after the post goes to the architect as a revised gate1. gate2's rule is unchanged. Rejected: a 10-minute timer (halves the idle, keeps it); closing open questions at the post (an override would miss the plan); releasing the press on any user answer (an override must reach the plan first); a new `assumed` verdict form (parser, deck and both definitions change).
