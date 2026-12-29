---
status: proposed
date: 2026-12-29
tags: [privacy, hooks, sessions]
supersedes: []
superseded_by: []
paths: [hooks/push-check.js, hooks/shell-write-guard.js, scripts/personal.mjs, deck/run-env.mjs, deck/headless-start.mjs]
---
# Git runs the personal text check before an agent's push

Pilot worked out what an agent's `git push` would send by reading the typed command, so it never saw PowerShell and refused clean pushes it could not read. We decided that git runs the check: each session's settings file carries, in its environment, a git setting (`hook.pilot-personal`, git 2.54) that starts pilot's scan before a push, with the exact commits git is about to send. This amends ADR 0303, whose check on an agent's own `git push` it replaces; the checks before `integrate`, `handoff` and `land` and in the host adapter stand. Git runs the repository's own push hook after ours, whatever its `core.hooksPath`, and nothing in the repository changes. A small check of the command's words stays, for what git cannot see: `--no-verify`, a change to the setting, and an agent allowing a text itself. An agent may still push clean text past a repository's own push checks: `--no-verify` is refused, and the refusal names the form `git -c core.hooksPath=/dev/null push`, which skips the repository's hook and keeps ours. A push git would not check is refused. Rejected: a hook in the user's repository, which would replace theirs; `core.hooksPath` pointed at a pilot folder, which replaces every hook they have; a `SessionStart` hook, which reaches Bash only; and keeping the reading of commands for older git.

**Consequences**: an agent can skip a repository's own push checks, such as its tests, without asking; pilot's agents need git 2.54 and a session opened by `pilot start` or the deck, and stock Ubuntu, Debian and macOS ship an older git; pushes made by a script an agent runs are checked too; a session keeps the check it started with until it is opened again; and a determined agent can still get round it, since this stops accidents.
