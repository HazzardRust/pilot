# Design notes: author-passthrough

- Ticket itm_ddbd9b006a99; analysis itm_d14e9f571444; proposal itm_297ad48f2809. Merge thread itm_6fddc068fcdd: merged none.
- Spec as posted to the user by main: itm_714a71cb2c31 (1, 1b, 2, 3, 4). Depth question itm_c3474bd178c8 (default forks).
- Drift: feat/process-records and feat/pin-history also edit agent definitions and the four prompt pins; S2 owns every pin edit in this run so the conflict is one file set at landing. 4cc0d234 changed pilot-co-pilot.md, pilot-implementer.md, pilot-architect.md just before this cut.
- `undefined` vs `""` author readers: deck/store-core.mjs:574, deck/question-shape.mjs:29, deck/blocked-shape.mjs:39, deck/store-items.mjs:138,525,578, deck/server-tools.mjs:455,468,534, deck/closing-report.mjs:237.
- The analyst's batch.js/order.js were deleted (logbook 00:29:39), hence S3.
- Spec 3 needs the deck MCP in a scratch session: `--plugin-dir` or `--settings` enabling the plugin, PILOT_DECK_DIR temp, PILOT_DECK_PORT not 4321.
