# deck-ui-keyboard-speed: design notes

## Line 4 measurement (2026-11-30, architect)

Scratch daemon from the worktree at be3c77e9 (`PILOT_DECK_DIR=<copy> PILOT_DECK_PORT=4321x PILOT_DECK_NO_OPEN=1 node deck/daemon.mjs`), on a copy of `~/.claude/pilot/deck.json` (6.25 MB, 1392 items, store v4). Auth is `Authorization: Bearer <deck.secret>`; POSTs also carry `Origin`. A wait is `POST /api/tool` `deck_wait` with `untaken: true`. Stop a scratch daemon with `POST /api/exit {"version":"99.0.0"}`, which writes the cpu profile.

| Path | Waits parked | Median ms | Max ms |
| --- | --- | --- | --- |
| GET /api/view?screen=home | 0 | 356 | 395 |
| POST /reply | 0 | 573 | 871 |
| press to Rune-like refetch done | 0 | 1086 | 1382 |
| POST /reply | 5 | 2302 | 4931 |
| press to Rune-like refetch done | 5 | 2842 | 6171 |
| user's live deck, view GET (read-only, 3 runs) | live | 3053 | 4936 |

Micro-timing in-process: `JSON.parse` 24 ms, `readDeck` 53 ms, `structuredClone(deck)` 24 ms. `view/reads.readDeck` 258 ms with 6 store opens. `viewOf` 33 ms with 0 opens.

`--cpu-prof` top self time: readDeck 15.4%, readFileUtf8 6.8%, GC 2.7%, store-codec `mapAt` 2.5%, `path.join` 2.3%, writeDeck 1.5%, `decodePath` 1.5%, realpath 1.0% (56.8% idle).

Unexplained: with 5 waits the first change fired 5 `changed` events, and later changes fired 1 each.

## Why not the user's word "cache" as an HTTP cache

The view is 13 KB, so transfer is not the cost. The cost is the server parsing a 6 MB file per caller. The cache is in-process, keyed on the file's stat, because CLI processes write the store too (atomic rename, so the ino changes).
