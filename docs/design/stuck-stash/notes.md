# stuck-stash design notes

- Store read 2026-12-07 (`~/.claude/pilot/deck.json`, read only): 15 `Assumed: Skip it` closes; 8 owed work, 5 none, 2 unknown (title a tool name). Archives hold 6 (2026-12) and 9 (2026-11) more, not classified.
- itm_0eeb32ba37ce's denial reason was "Classifier unavailable": an auto-mode outage alone produced a denial and then a skip.
- `hooks/lib/blocked.js` `WINDOW_MS` (10 min dedupe) is unrelated to `DEFAULT_MS` (20 min).
- `pilot-architect` and `pilot-qa` waits receive a default through `handsTo` (`deck/items.mjs:404`), so S5's `DEFAULT` reaches crew waits too.
