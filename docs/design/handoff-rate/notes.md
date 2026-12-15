# handoff-rate: design notes

## Overlap with feat/handoff-trace (whoever lands second)

feat/handoff-trace (parked red at cdd453aa) and this run's S3 both edit `step()` in `hooks/lib/wrapper-log.js`.

- feat/handoff-trace adds, after the `root` line:
  `if (typeof row.reason === 'string' && REASON.test(row.reason)) kept.reason = row.reason;`
  It also adds `REASON` to `module.exports`.
- S3 adds one line in the same place, keeping `tokens` as a bounded safe integer.

Resolution: keep both lines (the order does not matter) and both exports.

`hooks/test/trace-step.test.js` gains tests on both branches. Keep both sets.

`deck/trace.mjs` is touched only by feat/handoff-trace (L5).

## Counts from the live trace, 2026-12-08 (counts only)

- 1,736 rows, no `.old` yet, first row 2026-11-26T10:54Z.
- Pilot: 112 items, all with a `posted` row. Steps: handed 104, cleared 103, submitted 103, resolved 109, failed 6, letgo 7, woken 3.
- Crew: 17 `crew-handoff` items posted, all with a ticket. There are also 805 `stopped`, 155 `granted`, 93 `released` and 93 `spawned` ticket-only rows; these are not hand-offs (A5).
- Pilot posts by local (Brisbane) day: 11-27 5, 11-28 3, 11-29 4, 11-30 4, 12-01 5, 12-02 8, 12-03 8, 12-04 8, 12-05 41, 12-06 16, 12-07 10.
- By UTC day, 12-05 is 53. That is the ticket's figure.

## Found issue

A chain hand-off (`deck/chain.mjs:107`) is posted through `postItem` directly, so it writes no `posted` trace row. This is spec 7, built in S3.
