---
status: accepted
date: 2026-12-05
tags: [hooks, deck, session-start, handoff-mod]
supersedes: []
superseded_by: []
paths: [docs/design/session-start-deck-wait/architecture.md, hooks/lib/deck-wait.js, hooks/session-handoff.js, deck/run-look.mjs]
---
# A session's two start-up calls wait up to 3 s for a refused deck, and nothing else waits

The deck is started by the session's MCP client, which races the SessionStart hooks, so a start-up call can reach the deck's port about 2 s before the deck listens; 25 of 37 C7 lines in `wrapper.log` were that refusal. We decided that the lane's first `deck_read` (`hooks/session-handoff.js`) and the mod's `POST /api/started` (`deck/run-look.mjs` `start()`) go through one start wait, `whileRefused` in `hooks/lib/deck-wait.js`: a refused connection is retried every 250 ms until 3000 ms from the first attempt, the last attempt starting at the bound itself, and the call that answered after a wait logs `lane: deck answered after <ms> ms` or `mod: deck answered after <ms> ms`. The bound and the interval are constants in that module, with no environment knob.

Only a refusal waits (L2): `err.code` or `err.cause.code` `ECONNREFUSED`, which sent nothing, so a retried release cannot release twice. A timeout, a 401 or a 5xx is a deck that is there, and fails at once with today's line. Rejected: retrying timeouts too (a 1.5 s attempt would overrun the lane's 5 s hook budget, and a POST that may have been received could release twice).

Only the two start-up calls wait (L3). Rejected: a wait inside `hooks/lib/deck.js` `request()`, which would stall every hook 3 s on a dead deck, in a file already past its line limit; two copies of the loop, whose bound would drift.

A deck that never comes fails each call once, after the bound, with today's line word for word (L4), so `deck/stopper-logs.mjs` keeps matching it. Rejected: a "deck starting" marker from `ensureDaemon`, since the hooks can run before the client has probed and the marker would be absent exactly when the deck is coming.

**Consequences**: a session whose deck is not running starts about 3 s later than before, the lane and the mod paying it in parallel, inside the lane's 5 s hook budget with about 1.8 s to spare. The one case past the budget is a deck that first listens near the bound and then answers slowly: the read that answers carries the 1.5 s request timeout and the record read after it another 1.5 s, so 3 + 1.5 + 1.5 s can pass 5 s and the host ends the hook; that slow deck is the timeout case, out of scope here. The tests of a dead deck each sit out the real 3 s. A fetch to a port the fetch spec blocks (port 1) is not a refusal and still fails at once.
