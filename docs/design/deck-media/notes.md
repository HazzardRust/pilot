# deck-media design notes

- Archive logbook read at 01:21Z: confirmed H1 (credential scan per row string, ~85% of 3.4 s); observed whole-View refetch (`live.rs:199-208`), one view worker with a 10 s timeout, archiveDetail building all rows. §3's archive table answers these four.
- Rune rev 7cba77c checkout: `C:/Users/jrylk/.cargo/git/checkouts/rune-c9b805e9ed8a3730/7cba77c/`. `rune-media` is a default feature, and `Player::request(url).header(..)` is at `crates/rune-media/src/video/mod.rs:216,312`.
- chrome-devtools-mcp 1.9.0 screencast: `build/src/tools/screencast.js` in the npx cache; needs `--experimentalScreencast` plus ffmpeg on PATH; formats `.mp4`/`.webm`.
- Spec numbering: the pilot named the card's Teach me as line 14, so the edge-case line is 15.
- Frame rate and overscroll (analyst): not covered by spec 3's `keepMedia`, which changes what is swapped, not how.
