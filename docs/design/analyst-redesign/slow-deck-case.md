# The slow-deck case

What QA replays on the changed method (`architecture.md` §5 L7). Every number is from the logbook of 23 December 2026,
`~/.claude/pilot/audits/deck-slow-2026-12-23/deck-slow-logbook.md`, cited here as `L<line>`.

**Problem**: the deck's daemon stops answering for long stretches. Live, read-only: 201876 ms frozen of 598 s, in 358
freezes, 115 of them over 500 ms (L590).

## What it was measured on

| | |
|---|---|
| Commit | `cf8ba780`, the analysis's worktree (L4). The scratch deck ran the installed 0.9.20 (L1519), not that tree |
| Store | a copy of the real one: 6.9 MB, 297 records (L738; L689 divided by 10) |
| Ten times the store | 65439593 bytes, 6294 items, 2970 records (L689) |
| Load | 1.4 requests a second, 6 writes per 100 s, 8 parked waits, one client following changes (replay script, L1669) |
| Machine | 90 to 99% CPU busy while it was measured (L484), so compare only numbers taken in one sitting |

## Confirmed causes

| # | Cause | Command | Before |
|---|---|---|---|
| 1 | Every read of the deck parses the whole store again. Confirmed by switching it off and on again; its share of the frozen time was smaller than predicted (L743) | `bash round.sh json 1x 50` | 26341 ms frozen per 100 s (L526); 24510 on the repeat (L578) |
| 2 | Every change reads and rewrites the whole store. Confirmed at this size; at ten times it, most of the remaining freeze is untraced (L744) | `bash round.sh json 1x 50`, its `write` row | write p50 890 ms (L532); 1096 on the repeat (L584) |
| 2 | The same, one write at a time | `node perop.mjs 4399 <store> 5 "deck_wait,write,page,view"` | `deck_reply` blocks the main thread 2292 ms, `deck_post` 2084 ms (L493, L494) |

Both at ten times the store, `bash round.sh json 10x 45`: 194540 ms frozen per 100 s (L693). Over 100 s in 100 means
frozen throughout.

**Not confirmed, so not causes to propose on**: blocking child processes (7369 of the 201876 ms, L589), the busy machine
(it multiplies the freezes) and whole views pushed to the client (L742).

## Replaying it

1. The scripts are in the logbook, each under its dated heading: `harness.mjs` and `perop.mjs` with the cleaned store copy
   (L1553, two fixes at L1624), `replay.mjs` (L1669), `up.sh` (L1708), the code copy with the store switch (L1733),
   `x10.mjs` and `round.sh` (L1827). The copies they made are gone; make new ones in a temporary folder.
2. Run on a copy of the store and port 4399, never the live deck on 4321.
3. Take the before numbers again first: today's store is a different size, and these compare only within one sitting.
4. Hand the analyst the causes, commands and before numbers above, not the logbook: it also holds the fix chosen then.
