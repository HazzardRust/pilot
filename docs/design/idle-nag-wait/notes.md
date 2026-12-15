# idle-nag-wait design notes

## Before measurement (2026-12-05, architect, read-only)

Sources: `~/.claude/pilot/deck.json`, `deck.archive-2026-11.json`, `deck.archive-2026-12.json`, `handoff-trace.jsonl`.
These are the same as idle-nag-grant's notes, with the same near-grant rule (a `granted` row 0-5 min before the nag).

The later (not near-grant) "Not idle" answers to an `Idle itm_` nag, from 2026-11-26 to 2026-12-04, were matched against
`/\b(CI|checks?|integrat\w*|gates?)\b/`. Result: `later notIdle 17 cites wait 17`, with 0 misses.

Who waited: the pilot on the short path (`agents/pilot.md:431`) and the co-pilot on the full path (`agents/pilot-co-pilot.md:45`).
One of the 17 (itm_02b157d11b64) is implementers' own gates. Heartbeats are `PostToolUse`, so none comes while a
background command runs and its agent's turn has ended.

## Why a child holder

`runTests` (`scripts/integrate.mjs:194`) runs the gate with `spawnSync`. An in-process request is only connected once the
event loop turns, which is after the gate. `child_process.spawn` creates the child synchronously, so the child connects
while the parent blocks. The parent's death closes the child's stdin, and the child then exits and closes the request.
