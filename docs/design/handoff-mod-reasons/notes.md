# Design notes: handoff-mod-reasons

- 2026-11-30 ~13:20Z: `pilot tickets` timed out twice. `curl /api/health` took 11.3 s, 3.6 s, 3.3 s and 2.2 s, all 401
  without the secret. The deck was stalling while this was designed.
- `~/.claude/pilot-inbox/claims`: `posted-12540.stamp` = `itm_729a7fea0c65` (written 08:10Z), `mod-12540.stamp`
  (03:27Z), no `clear-typed-itm_9789fd46f239` and no `clear-typed-itm_729a7fea0c65` claim. Four stale
  `posted-*.stamp` files remain from 2026-11-29 and 11-30.
- `handoff-trace.jsonl`: 9789 posted 08:06:02Z, 729a posted 08:10:25Z, failed 08:31:11Z and 08:32:56Z; 729a handed
  08:34:06Z to a fresh session (the lane), so it was picked up later by hand.
- `wrapper.log` 05:01:09Z: `could not release the co-pilot at start (The operation was aborted due to timeout)`.
