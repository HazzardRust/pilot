# reports-out-of-start: design notes

- Start measure method: for each `~/.claude/projects/C--Users-jrylk-Projects-pilot/<session>.jsonl`, sum the
  `tool_result` content lengths and SessionStart `hook_additional_context` attachments before the first user prompt.
  `prompt_snapshot` attachments are logs, not context, and were left out. Sessions measured: 05f9ece5, bc4c88a3,
  93653341, 6b6149bf, 7f9c9821 (2026-12-05/06), all after the 74 reports were closed by hand.
- `deck/store-items.mjs` was 799 lines at c6f33380 against the 800 bar of `deck/test/facades.test.mjs`.
- Merge thread `itm_9836f798a856`: merged none, no red ticket shared the surface.
