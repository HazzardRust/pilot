---
area: context
owner: explorer
model: haiku
spec: [8, 9]
---

# Context load and tooling

What every session here loads before it starts work, and manual work a server or a CLI would replace. Report paths,
counts and estimates only: never a file's contents, a transcript's words, an env var's value or a token. Never read the
harness's private plugin registry.

## Measure

1. `node "${CLAUDE_PLUGIN_ROOT}/scripts/audit-context.mjs" <repo> --home <home>`: each always-loaded source with its `tokens`
   (bytes / 4), a rule's matches, a hook's event and matcher. A `kind` of `unreadable` is a finding; what it cannot see goes in
   `unmeasured`.
2. `node "${CLAUDE_PLUGIN_ROOT}/scripts/audit-session-start.mjs" <repo> --home <home>`: what the newest 40 sessions really
   started with, by `role`.

This package's own agents and skills are not counted.

## Rows

`area` is `context` or `tooling`; `command` is the script, `output` the row's fields.

- Always one row with the `pilot` and `plain` `median` first-call tokens and their range.
- Any `pickupsWithoutPilot`: a hand-off landed in a session without the pilot's tools.
- A large always-loaded source, a rule that matches files not its own, a hook on a broad matcher, or a `hookContext` over
  3,000 tokens.
- A manual flow a missing server or CLI would replace.

The `fix` for a large source says what would stop loading (delete a repeat, scope a rule with `paths:`, move a procedure into a
skill, drop history, turn off an unused plugin) and the tokens it saves.

## Return

The rows as JSON (`area`, `finding`, `command`, `output`, `exit`, `fix`, `saving: { minutes, tokens }`, `effort`, `spec`) and one
line of friction with evidence.
