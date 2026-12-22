# status-line-truth: design notes

- Probes (read-only, 2026-12-15): `echo $CLAUDE_CODE_SESSION_ID` → `2979bd59-…`; the live usage file's entry for `c:\users\jrylk\projects\pilot` has `session_id 2979bd59-…`, `ctx 43`, `tokens 172620`, `window 1000000`; its top-level `session` was null, `weekly {pct 54}`.
- The user's `~/.claude/settings.json` `statusLine` is claude-meter, not the pilot's; pilot sessions get the pilot's line from `pilot start` (`scripts/install-settings.mjs:554`). A plain `claude` session writes nothing to the usage file.
- Rejected for ownership: a `claude` field through `/api/runs` (`server-routes.mjs` 795 lines, `store-runs.mjs` 799; the line bar is 800); a PreToolUse stamp of the session on every deck call (an `updatedInput` voids auto mode's review, `hooks/deck-author.js:21`); matching the status line and the client by parent pid (the status line may run under a shell).
- The old writer's `decksWith` keeps every fresh entry whatever its key, which is why L1 keeps the `decks` map name.
