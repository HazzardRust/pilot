# Design notes: status-line-tabs

- The user's picture: `C:\Users\jrylk\Pictures\Screenshots\Screenshot 2026-12-23 161652.png`. Grey words and ` - `, bold percentages, `61%` in orange, `5%` and `13%` in green. Its 61% is from another base.
- 245,000 tokens is past the 225,000 advisory, so the guard's yellow matches the picture's orange.
- Live readings, 2026-12-23: entries 1, 8 and 17 s old, window 1,000,000, `refreshInterval` 30.
- The Rune deck already draws a tab's code alone when it equals the name, so the numbers vanish there as soon as the server sends names; `tabs.rs` still changes, for long names.
- One Cargo target folder shared between two worktrees gave the second one the first one's library (itm_25b81bea0a68).
