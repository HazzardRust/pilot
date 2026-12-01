# deck-view-worker design notes

## Concurrency probe (architect, 2026-11-30)

A scratch daemon from 029dbeff (`node deck/daemon.mjs` with `PILOT_DECK_DIR` pointing at a temp copy of `~/.claude/pilot/deck.json` (6.49 MB) with every landing dropped, a free `PILOT_DECK_PORT`, and `PILOT_DECK_NO_OPEN=1`).

The load: K concurrent `GET /api/view?screen=home` with `Authorization: Bearer <deck.secret>`. Alongside it, a loop alternates `GET /api/health` and an unauthorised `GET /api/view` (401), with a 5 ms gap. 3 reps per K.

| K | views/s | worst health ms | worst 401 ms |
| --- | --- | --- | --- |
| 1 | 16.2-19.3 | 27-35 | 26-31 |
| 20 | 35.4-40.4 | 27-513 | 53-514 |

Daemon RSS after the runs, read from `/api/health`: 179 MB.

## Prototype (an earlier session, against `main`, not the snapshot)

From `bench-out.txt`, worst in-process tick at 20 views:

| Mode | Worst tick at 20 views |
| --- | --- |
| inproc | 10.6 s |
| snap emulation | 4.7 s |
| worker + snap | 31-40 ms |

Worker heap 81-90 MB each. The prototype's worker read `listAgents()` and `heldWaits()` in its own thread, so it served an empty roster. One write cost a view 340-377 ms, against 320-328 ms warm.

## Explorer sweep: state reached by the view

- Only `deck/agents.mjs` `decks` and `held` are runtime state set on main. `crewSeen` is reached only through `lanesOf`, which the view does not call.
- `readDeck()` can write: migration at `store-core.mjs:178-185`, recovery at `:157-159` (L6).
- No timer, server or `process.on` handler is started at import anywhere in the view's tree.
- `PILOT_DECK_DIR` and `PILOT_USAGE_FILE` are read per call from `process.env` (L4).
