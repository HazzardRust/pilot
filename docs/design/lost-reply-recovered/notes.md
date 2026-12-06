# Design notes: lost-reply-recovered

- 2026-12-05 harness probe: a background Bash printing `REPLY itm_probe ...` completed with a task-notification of status, description and output-file path only; no output text. C2's harness half reproduced.
- 2026-12-05 store replay (itm_4207b6250742): QA's qa-authored 02:52:54 message about paging sits inside 4679's 5-min window, so a time-and-author rule alone still reads 4679 answered. Line 2 (the lane) is what recovers the incident; line 7 pins both.
- Recount: `recount.mjs` beside this file, over the live store, read-only: 32 / 14 / 12, flips itm_dcd13c09ca0f seq 4407 and itm_41bfaf0383e7 seq 4750. A first static recount (no time-up cut) showed 0 flips because later qa messages hours on count; the cut at deliveredAt + 5 min is the fallback's own moment.
- `deck_read` hands over what it returns on the reader's owned threads (server-tools.mjs:440); `read-window.test.mjs:149` pins that a windowed-out reply is not handed over, which is why S2 keeps only handed-over replies.
