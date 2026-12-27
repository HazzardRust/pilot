---
status: proposed
date: 2026-12-24
tags: [deck, human-steps, explorer, permissions]
supersedes: []
superseded_by: []
paths: [deck/explorer-summons.mjs, agents/pilot-explorer.md, docs/design/explorer-any-command/architecture.md]
---
# A summoned explorer may run any command, with common slips blocked

We decided that the explorer the deck starts on a Human steps thread has a shell and acts on the user's reply at once. This
amends ADR 0278 L4-L6, which made the summons read-only.

## Context

A user asked on a Human steps thread "can you do what is left over", and the explorer answered that its shell and file search
were both denied. They asked for "any command", and were told that no block on it can be a real lock.

## Decision

- **Any command, common slips blocked** (L1): a merge, a push to main, master or a pilot branch, a push of whatever is
  checked out, `pilot land`, `pilot sync` and opening the deck's sign-in files are refused. It is a guard, not a lock: the explorer runs as
  the user, so another route to the same end (a script that pushes) is not blocked.
- **It acts at once** (L2): the user's reply is the go-ahead, and the answer names each command and its result.
- **The start stays `dontAsk`** (L3), with `Bash`, `Read`, `Grep`, `Glob` and `deck_reply` allowed; never `bypassPermissions`.
- **Slips are deny rules** (L4) in the explorer's own settings file, matched anywhere in the command. A deny wins over any
  allow rule the user holds. A push must name its branch, so a bare `git push`, a push of `HEAD` or `@`, and one
  with a flag before its branch (`git push --force`) are blocked; `git push origin side -u` is not.
- **Not blocked**: `git push <another remote>` with no branch, since no rule can tell a remote's name from a branch's, and any
  form no rule names, such as a script that pushes.
- **One shell** (L5): PowerShell, Edit, Write, the web, delegation and the other deck tools stay denied.
- **The rules live in the brief** (L6) the deck writes on stdin; the agent file points at it. The brief holds two fences: the ask
  (the user's replies nobody was handed yet) and the thread, which is data.

## Rejected

- *A fixed read-only command list*: a real limit, but it cannot do a step.
- *Showing the command before running it*: a second reply for every step.
- *`--restricted`*: it drops the user's allow rules, which add nothing here, and their ask rules, which help.
- *A hook that parses commands*: more code, and still not a lock.
- *Allowing PowerShell too*: a second set of slip rules to keep.
- *A second agent*: explorers the pilot spawns stay read-only with the one file.

## Consequences

- What the explorer deletes or pushes on request is not undone by reverting this change.
- Whether the model keeps to the ask, and passes project code changes to the pilot, is behaviour and not enforcement.
- A shell can send a secret elsewhere; the deck's credential refusal covers only the explorer's replies.

## Amends

- ADR 0278 L4-L6: the summons is no longer read-only, and its brief splits the ask from the data.
