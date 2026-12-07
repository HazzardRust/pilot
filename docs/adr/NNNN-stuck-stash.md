---
status: accepted
date: 2026-12-08
tags: [deck, lanes, pilot]
supersedes: []
superseded_by: []
paths: [docs/design/stuck-stash/architecture.md, deck/stash.mjs, deck/items.mjs, deck/blocked-shape.mjs, deck/status.mjs, deck/wait.mjs, agents/pilot.md]
---
# A stuck ticket in any lane is stashed: its lane frees, its items stay open, and the last answer brings it back

This amends ADR 0252 L3-L5, ADR 0204 L8 and ADR 0153 L5. When the user left the deck for a long time, a ticket stuck on a blocking question or a refused step was moved past it by the 20-minute default, which closed the item `Assumed: Skip it`; of 15 such skips in the store on 2026-12-07, 8 left work owed, two of them worktree teardowns. Only the co-pilot's held yellow ticket ever left its lane; a stuck red or green ticket held its lane for as long as the user was away, and the questions on tickets not in hand sat in a closed fold (#235).

We decided (stuck-stash L1) that a stash is the existing `paused` mark widened to every stage: `isPaused` reads any open ticket with a `paused.question`, and `paused.resume` names the stage the ticket returns to, an absent one reading `yellow`, as every yield before this wrote it. A live red or green ticket whose open blocking question or walkthrough has no message from the user and no default `YIELD_MS` past its `postedAt` is stashed by the deck's yield timer in one write (`stashTicket`): `paused = { question, at, resume }` with its own stage, `live` deleted so its lane's next ticket is taken, and a `Stashed <id>` deck line on the question, which gets no resolution. A landing ticket and one already paused are never stashed. A yellow ticket keeps the co-pilot's drain first (ADR 0153), so this amends L5 there: the co-pilot's held ticket is no longer the only one that leaves its lane.

We decided (A4, assumed) that a red or green stash needs no drain: no co-pilot holds those stages, so the deck clears `live` and the stashed architect or QA keeps its background wait and takes the answer. A stashed ticket's agent therefore stays alive beside the next ticket's, counted in the budget.

We decided (L3) that the answer, or the pilot's close, that clears a stashed ticket's last unanswered blocking item puts it at the head of `paused.resume`, or of the stage it stands in if it moved while stashed (a gate1 signed meanwhile), ahead of every ticket there, a resumed green one included, and writes one `Resumed <id>` deck line on its thread, which `handsTo` gives the pilot's wait; the pilot takes it when its lane frees, or co-pilots it if yellow. `resumeIn` lives in `deck/stash.mjs` with the rule that stashes.

We decided (L2, A2) that a ticketed `Blocked:` step offers Skip it only when every segment of its command is check-only (`CHECK_ONLY`), decided once by the deck at post for the hook's and the pilot's posts alike. Any other step carries no Skip it and no `recommended`, so it never defaults and its ticket stashes. This amends ADR 0252 L3-L5, under which every `Blocked:` step recommended Skip it, was taken as Skip it after 20 minutes and never yielded.

We decided (A3, assumed) that questions and walkthroughs never fold, whichever ticket they name; only threads that ask nothing, such as reports, still fold behind the ticket in hand. This amends ADR 0204 L8: other tickets' asking threads are cards on home, though full listing of every thread stays off the table. `pilot wait` prints a deck default as `DEFAULT <id> "<title>"`, never `REPLY`.

Rejected: a new `stashed` ticket state (a state migration for what a mark says); a drain for red or green like yellow's (no co-pilot to drain, and the deck cannot stop an agent); classifying the Skip-it in `hooks/lib/blocked.js` (CommonJS, and misses the pilot's own posts); a debt denylist (a miss is silent debt again); folding nothing at all (the full listing L8 refused).

**Consequences**: a stuck ticket no longer holds a lane or loses its work to a default; the user returns to every open question as a card, and answering them restarts the stashed tickets at the heads of their stages. More tickets stash, each cheap since the lane frees, and home grows by other tickets' open questions. `YIELD_MS` and `DEFAULT_MS` are unchanged. A revert reads a stashed ticket as paused only when it is green, so a red stash written before a revert reads as a red ticket that is not live, which its lane may take again.
