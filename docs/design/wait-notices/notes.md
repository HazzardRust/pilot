# wait-notices: design notes

- The analysis logbook and the two scratch benches (`bench/roster.mjs`, `bench/waits.mjs`) are in a temp scratchpad, not the repo. Their method: a seeded scratch deck, 2 page clients refetching on `changed`, 5 fake agents beating every 120 s for 240 s (20 notices; 7 at 60 s), and 5 keys looping 58 s `deck_wait` parks with a 1 s gap (32 for 16 polls; 10 with an overlapping looper). `--crew` ports both into `scripts/bench-deck.mjs`.
- press-read-once was on `origin/feat/press-read-once` and not on `hazzardrust-pilot` (0fd905b8) when this was designed. Its `agents.mjs` diff tags the four `announce` calls with `roster-join`, `roster-leave`, `wait-hold` and `wait-release`.
- `release()` in `server-tools.mjs:732` runs before `noteActive`, so with announce-only grace `quietAt` after a poll is `return time + LIVE_WINDOW_MS`, exactly as today.
- At the time of design, `holdWait`'s `since` restarts each poll, because a release deletes the entry. Keeping a count-0 entry through the grace makes `listening since` mean the start of the loop.
