---
status: accepted
date: 2026-12-05
tags: [deck, run-record, integrate, trailers]
supersedes: []
superseded_by: []
paths: [docs/design/evidence-trailers/architecture.md, scripts/trailers.mjs, deck/runs.mjs, deck/server-tools.mjs, deck/tools.mjs, hooks/session-handoff.js]
---
# A slice's trailer lines live in the run record, on one allow-listed rule

A slice's `Evidence:`, `Reviewed-by:` and `Fixes:` lines lived only in the conversation between the implementer's report and `pilot integrate`, so a clear, reset or hand-off lost them. We decided that the pilot or co-pilot sends them in the `deck_status` call that moves the slice's row to `pushed <sha7>`, as `trailers: {"S<n>": {at, lines}}`, and the deck keeps them in one record field, `trailers`, after `friction` in `RECORD_ORDER`, mirrored to run.json (L2, A1). A call's slice replaces that slice's entry whole and leaves the others; `lines: []` removes it (L5). `at` is the slice tip the lines were reported at, 7-40 hex (A2). The lines stay after integration (A4). The session-start hook leaves `trailers` out of the record it hands a fresh session, so twenty slices of evidence never clip `next` (spec 5).

The rule a line must meet lives once, in `scripts/trailers.mjs` (L4): `TRAILER`, one `Key: value` line; `RECORDED_KEYS`, `Evidence`, `Reviewed-by` and `Fixes` only; at most `MAX_TRAILER_CHARS` (400) characters, no control, line-separator or format character; at most `MAX_SLICE_TRAILERS` (24) a slice; slice keys `S1`-`S99`. `trailerRefusal(line, keys?)` names why a line fails, and the deck refuses the call naming `trailers.<key>...`. The lines reach git as argv, never through a shell, and the allow-list keeps a recorded line from forging another trailer such as `Co-Authored-By` or `Signed-off-by` (L3). Rejected: a `trailers` cell on each slice row (the deck's table, read at a glance); free keys, matching argv's looser rule; a copy of the rule in `deck/`; appending, which keeps a fix round's stale lines.

**Consequences**: run.json grows by about 1 KB a slice. `pilot integrate` can take a slice's lines from the record rather than the brief, and refuse a tip that moved past `at`; that is spec 2 and 3, on the same rule.
