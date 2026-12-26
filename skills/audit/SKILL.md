---
name: audit
description: One read-only housekeeping audit of the current repository for agents - what makes an agent slow, expensive or error-prone here - measured in a scratch worktree, never guessed, and posted to the deck as one ranked, evidenced list the user picks fixes from. Use when the user says "audit this repo for agents" or runs /pilot:audit. Changes nothing in the repository.
---

# Audit

**The goal:** the user gets one ranked list of measured fixes to pick from, and the repository is exactly as it was
found. `pilot:pilot-auditor` measures and owns the deck thread; you prove nothing changed.

## Before

Snapshot the repository's git state into `<scratchpad>/audit-before.txt`: `git status --porcelain`, `git branch -a`,
`git stash list`, `git worktree list`. Not a git repository: say so and stop.

## Run the auditor

Spawn one `pilot:pilot-auditor` in the background with the repository, your scratchpad, the report path
`<scratchpad>/audit-<stamp>.json`, and whether a run is live here, with its slice's name as the status table spells it.
Wait for `measured: <report path>`. If it ends without that, tell the user what it reported and post nothing.

## Hand over

1. Take the same snapshot as `audit-after.txt`. Any line that differs is shown to the user, never hidden or tidied away.
2. Set the report's `minutes` to the wall time since the spawn; `tokens` stays null.
3. Run `node "${CLAUDE_PLUGIN_ROOT}/bin/pilot.mjs" audit save <report.json>`. It prints the JSON, Markdown and `.deck.md` paths;
   on exit 1, send the auditor the refused rows once.
4. `SendMessage` the auditor `{ deck: <.deck.md path>, report: <json path>, differs: [the lines that differ, or none] }`. The
   thread is its from here. When it reports, give the user the item and ticket ids.
