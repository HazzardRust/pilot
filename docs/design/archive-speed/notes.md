# archive-speed design notes

- The page unit is a section because `memory.jsonl` writes about 1000 rows a day: a flat first-N page on the date sort is all today, and older days are unreachable without many presses.
- Search must match shown text: a raw match lets `q` probe a credential one character at a time (an oracle), which breaks archive-page L5 in effect though no value is sent.
- `server-wait.mjs` (799/800) and `server-routes.mjs` (795/800) leave no room: coalescing is the clients', and the route passes `Object.fromEntries(query)` on its existing line.
- `centre_key` (`app.rs:139`) keys screen and id only, so archive params never reset the scroll.
- The stale `pilot-slice-archive-page-s1` worktree holds an uncommitted edit to `deck/rune/tests/deck/live.rs` (S5's file); its branch is in the base. Left untouched.
