# idle-nag-grant design notes

## Before measurement (2026-12-04, architect, read-only)

Sources: `~/.claude/pilot/deck.json`, `deck.archive-2026-11.json`, `deck.archive-2026-12.json` (items merged by id),
`~/.claude/pilot/handoff-trace.jsonl` (`step: "granted"` rows, first at 2026-11-26T10:56:31Z).

A nag is a reply `from: 'deck'` whose text starts with `Idle itm_`. Its answer is the next reply not from the deck: it is
"not idle" if the text starts with `Not idle`, and "other" otherwise. A nag is near-grant when a `granted` row for the same ticket
falls 0-5 min before it.

Result: `{"beforeTrace":21,"grant<5m other":23,"later not idle":17,"later other":2,"grant<5m not idle":8,"grant<20m other":1}`.
This gives 51 nags since the trace began: 31 near-grant and 20 later. Of the 25 "Not idle" answers, 8 are near-grant and 17 later.
Across the whole store there are 72 nags, 27 answered "Not idle", which matches the analyst's 26 of 68 at its earlier cut.

The 17 later "Not idle" answers read "waiting on CI" or "integrate gate running" (for example itm_07f8cadfe11a,
itm_6c0d951b3d1c, itm_02b157d11b64, itm_9032402ff17d). In those cases the pilot runs the waits itself, and the pilot is
not yellow crew (`deck/lane-ticket.mjs:32`). This is the second cause in A1.
