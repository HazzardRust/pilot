---
status: accepted
date: 2026-12-07
tags: [hooks, deck, session-start]
supersedes: []
superseded_by: []
paths: [docs/design/pins-remeasured/architecture.md, hooks/lib/deck.js, hooks/session-handoff.js, docs/design/pins-remeasured/lane-timing.mjs]
---
# The session-start lane has one deadline, 4.5 s from its process start, and no deck call waits past it

This amends ADR 0256's consequences, which left one start past the lane's 5 s hook budget: a deck that first listens near the 3 s start-wait bound and then answers slowly, where the read that answers and the record read after it each carry the 1.5 s request timeout. Measured on a fake deck that listens 2.9 s after the lane starts and answers every call after 1.4 s, the lane settled about 7 s after its start, so the host ends the hook and the hand-off it had already claimed is never delivered.

We decided (pins-remeasured L4) that `hooks/lib/deck.js` holds one process-wide deadline, set with `setDeadline(atMs)` as a `performance.now()` moment and cleared with `undefined`. Under it every `request()` waits at most what is left (`min(REQUEST_TIMEOUT_MS, deadline - now)`), by its socket timeout and by a wall-clock timer, so a deck that trickles bytes cannot stretch it, and past it a call fails at once with `ETIMEDOUT` and sends nothing. `hooks/session-handoff.js` `main` sets it at `LANE_DEADLINE_MS` = 4500, which is 4.5 s from process start because `performance.now()` counts from there, and clamps `whileRefused`'s 3 s bound to the time left. No other hook sets it, so every other hook's requests keep the whole 1.5 s.

Rejected: a lower `REQUEST_TIMEOUT_MS` for every hook (it changes every hook to fix one); a per-call budget in each of the lane's callers (four places to forget); `timeout: 10` for the hook in `hooks.json` (every dead-deck start would wait longer, A5).

**Consequences**: on the worst path the lane delivers the hand-off without what the later reads would have added (the run record's extras, the yellow and owed lines, the lane lines), and a chain hand-off delivered past the deadline is left open, its resolve failing at once instead of being killed mid-call by the host; the claim still stops it being delivered twice. On a healthy deck nothing changes: every call answers long before 4.5 s. The 0.5 s left between the deadline and the host's 5 s is for node's own start and the payload write; a host that starts node slower than that still passes 5 s, which the 20 process runs of `lane-timing.mjs` read on the machine they run on, and CI does not. The deadline is module state, so a test that sets it clears it after.

We decided (pins-remeasured L5, assumed pending the user's answer) that a credential-scan shape fails only when its 128 KiB time over its 32 KiB time (`growthRatio`, fastest of 5) is at least `GROWTH_LIMIT` = 8 and its 128 KiB time is at least `GROWTH_FLOOR_MS` = 500 ms, because under bursty load a linear shape read 34.4x at 9.8 ms while the quadratic pre-S13 scanner read 16.3-16.8x at 3.9-5.4 s; a quadratic regression still under 500 ms at 128 KiB passes.
