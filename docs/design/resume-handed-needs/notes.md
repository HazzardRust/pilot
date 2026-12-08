# Design notes: resume-handed-needs

- 2026-12-06 live store profile (read-only): 741 items, 163 open, 125 in this repo (102 reports, 17 tickets, 1 chat, 1 user, 2 steps, 1 gate2, 1 question). Held: 0. Digest candidates: 1 (chat, 375 messages, 142,211 chars).
- Billing probe (docs-lookup, 3 pages): subagents draw on plan usage; `claude -p` under Pro/Max is not stated; `--bare` skips the subscription login. No startup latency figure documented.
- The hook's own `deck_read` passes no `repo`, so it hands no reply over (`deck/server-tools.mjs:446`); `/api/record` marks nothing either.
- `scripts/handoff.mjs` refuses on `unanswered` only; `held` rides by design (L3).
- lost-reply-recovered landed at 60573486 during planning; `answeredBy` is not needed for held (nothing follows the last message).
