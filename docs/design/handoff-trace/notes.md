# handoff-trace design notes

- Merge: itm_ecfa4e37a851, merged none (4 red tickets, none on the trace or the look). itm_3868ba78afa0 (boot race), posted later, was left queued: adjacent surface (the lane and `start`), and the merge thread was spent.
- Live tallies (2026-12-04, read-only over `~/.claude/pilot`): handoff-trace.jsonl, 1179 rows, 2026-11-26 to 2026-12-03. The step counts: posted 41/9, handed 36, cleared 35, submitted 35, resolved 40/9, letgo 5, woken 1, failed 3 handoff and 1 crew-handoff, and 4 `deck started` rows.
- wrapper.log C7 shapes: 16 `lane: deck read failed (connect ECONNREFUSED …)`, 12 `mod: no clear N (the deck did not answer: TimeoutError after N ms)`, 9 `mod: could not release the co-pilot at start (ECONNREFUSED)`. There is no `wrapper.log.old`.
- `failed` is written only by the user's press (`deck/server-routes.mjs:265-269`), never by code. A derived reason is therefore the only reason without UI.
- `deck/test/trace-deck.test.mjs:84` anchors ` failed crew-handoff item=<id>$`, so S1 must edit it.
- Questions: itm_82218972dc22 was answered Include deck-side timing (A1). itm_a0a4397895f4 was answered Follow-on ticket (A2).
