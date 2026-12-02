# deck-store-speed notes

What the two analyses found (2026-12-02), copied from their logbooks, which were in a scratchpad that may be cleared.

## Experiments

| What | Result |
| --- | --- |
| Store copy 2026-12-02 | 1612 items, 7.11 MB; 1404 closed, all live (ARCHIVE_DAYS 30, store began ~2026-11-21, ~130 items/day) |
| Press profile, 15 presses, scratch daemon | busy 3763 ms; inclusive readDeck 1860, addReply 1576, announceChange 1346, writeDeck 1083 |
| Closed-items-dropped copy (479 items, 4.24 MB) vs full, thread screen, 10 runs, interleaved | full total 1157 / 1181 ms; small 702 / 784 ms: -36..-41 % |
| Idle GETs on a scratch copy (ms median) | health 3, agents 3, runs?live=1 102, items 104, view home 133, record 1572 |
| GET /api/record every 2 s alone, 30 s | health p99 1880 max 2115; record p50 1666 |
| readDeck counter per record request | 8 |
| Stat-keyed readDeck cache, env toggle, on/off/on/off | record p50 339 / 1057 / 767 / 1100 ms; health max 406 / 1479 / 868 / 1166 ms |
| Cache on, --cpu-prof, 20 s | record long stalls 237-342 ms; inclusive idleRecordOf 2274, ownerFilter anon (store-runs.mjs:120) 2162, parkedTicketOf 1429 |
| Live daemon during stalls | 1359-1641 ms CPU per s (main + worker), machine 13-32 % of 16 CPUs: busy, not starved |

## Rejected by the analyses

- Incremental store (per-item files, append log): a multi-run redesign.
- Compact JSON: work is per item, not per whitespace byte.
- Threading one deck through the 8 helpers: rejected there as "large diff, one route"; this design takes it (L2) because the helpers already accept the pattern and `server-routes.mjs` must shrink anyway.
- Archive alone for the record stall: -40 % bytes gives -36..-41 %, short of 0.5 x.

## Architect's probe

Live store read only, 2026-12-02: 1633 items, 212 open, 10 open tickets, 4078 replies. Kept at 1 d: 536; with the open-ticket rule: 561 (2.07 MB of items, compact JSON, against 4.37 MB).

## Measuring

- Never the live daemon or `~/.claude/pilot`; copy `deck.json` and `machine.json` and point `bench-deck.mjs --store` at the copy.
- `pilot deck --help` starts a deck; do not run it.
- Timings swing 2-4 x under other sessions' test runs: only base and fix interleaved in one sitting count.
- The 250 ms gap a covered Rune window shows is Rune's own quiet timer (`covered_draw.rs:14`), not this feature.
