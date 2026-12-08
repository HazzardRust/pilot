---
status: proposed
date: 2026-12-05
tags: [permissions, auto-mode, start, security]
supersedes: []
superseded_by: []
paths: [docs/design/bypass-opt-in/architecture.md, scripts/bypass.mjs, deck/run-env.mjs, deck/session.mjs, bin/pilot.mjs]
---
# A repository the user opts in starts bypassed

We decided that a repository the user opts in on this machine, by typing `pilot bypass on` in a terminal, has its `pilot start` and the deck's Start open the pilot with `--permission-mode bypassPermissions`, visibly, and that every other repository starts exactly as before. This amends ADR 0196 L1 (a user's per-repository opt-in is not a crew fix) and the rejection of `bypassPermissions` in ADR 0035 (a watched window the user opened, never a headless one).

## Context

The user's sessions lose time to the auto-mode classifier: calls it refused that the user would have allowed, and far more often no verdict at all. They asked that `pilot start` launch Claude Code with permissions bypassed, as an opt-in per repository, since their two decks (`pilot`, `electrical-sales`) have different needs. Two records stood against it: ADR 0035 rejected `bypassPermissions` because "a session nobody watches is the last one to let past the classifier", and ADR 0196 L1 says "Habits change, permissions do not". So the run first counted what share of the crew's stops are the classifier's.

The stopper ledger over 30 days, `pilot stoppers --from 2026-11-05T00:00:00Z --to 2026-12-05T23:59:59Z`, measured at design on 2026-12-05; the last two lines are the same window with `--blocking`:

```
stoppers 2026-11-05T00:00:00.000Z .. 2026-12-05T23:59:59.000Z: kind count minutes union last24h label
C1 152 23019 18141 6 blocking question waits for the user
C2 219 10082 3635 1 question closed by the deck's timer, user away
C3 47 6349 6349 1 idle nag on a waiting ticket
C4 620 567 - 0 classifier gave no verdict
C5 38 347 - 2 red gate past the implementer
C6 9 365 364 0 hand-off failed or let go
C7 39 21 - 2 deck not answering a hand-off read
C8 64 5 - 5 auto mode refused a call
C9 2 0 - 1 lost trailers at a clear
Blocked posted 230 answered 125 waited 13020 dueUnflagged 52 matchRec 24 savedMin 4528
decision posted 34 answered 27 waited 9999 dueUnflagged 21 matchRec 17 savedMin 8757
```

The counts below are as measured on 2026-12-05; a re-run of the same window now gives more, as the stopper store grows.

- **By count, the classifier is most of the stops**: C4 (no verdict, 620) and C8 (refused, 64) are 684 of 1190 events, 57%.
- **By direct minutes, it is little**: 572 of 40755 ledger minutes, 1.4%. The ledger undercounts here: C4 and C8 take only gaps under 10 minutes, and a C1 wait a blocked step caused is not attributed to them.
- **Downstream, it is up to a third**: the 230 `Blocked:` items, each a blocked step posted by the `PermissionDenied` hook or by the co-pilot for a refused call, waited 13020 minutes, 32% of the ledger and 13020 of C1's 23019. That is an upper bound: a blocked step can have another cause, and the replay does not split them.
- `classifier.log` for the same window, by repository: `pilot` 552 no verdict and 38 refused; `electrical-sales` 120 and 23.

Claude Code's documentation, read 2026-12-05, fixes what the mode does: deny rules block in every mode, including `bypassPermissions`; allow rules have no effect in it; a tool an explicit ask rule matches still ends in a prompt or a denial; `.git` and `.claude` are allowed. `permissions.defaultMode: bypassPermissions` does not take effect from project or local settings (since 2.1.257). A subagent of a bypassed session runs bypassed, and Claude Code ignores its `permissionMode`.

## Decision

- **L2 The mode goes on argv.** `startArgs` (`deck/run-env.mjs`) appends `--permission-mode bypassPermissions` when the repository has an opt-in. Rejected: `defaultMode` in `~/.claude/pilot/start-settings.json`, one file shared by every repository and rewritten on every Start, so two Starts would race; `defaultMode` in the repository's `.claude/settings*.json`, which Claude Code ignores for this mode; `--dangerously-skip-permissions`, the same mode under a less greppable name.
- **L3 No opt-in, no change.** Without an opt-in `startArgs` adds nothing, not even `--permission-mode auto`, so the mode stays whatever Claude Code and the user's settings make it today. Rejected: pinning `auto` explicitly, which changes today's sessions.
- **L4 Both doors, one rule.** `pilot start` and the deck's Start both reach `openPilot` (`deck/session.mjs`) and so `startArgs`; both honour the opt-in, and so does the argv `pilot start` prints off Windows. A bypassed start says so: `pilot start` prints `pilot start: permissions bypassed in <repo>` on stderr and the window is titled `pilot (bypassed)`. Rejected: `pilot start` only, which gives one repository two doors that start in different modes.
- **A1 The opt-in lives in `~/.claude/pilot/bypass.json`**, machine-local, keyed by the repository's `git rev-parse --show-toplevel` and written by no code of this package but `scripts/bypass.mjs`. A second machine opts in again; a worktree of an opted-in repository is its own key and starts in today's mode; a directory outside git is never bypassed. Rejected: a tracked file, which a clone or a pull could use to opt the user in; `.claude/settings.local.json`, which Claude Code ignores for this mode and which would cover every `claude` started there; the deck's store, which needs the daemon up and has write routes.
- **A2 Only the user sets it.** `pilot bypass on` refuses with exit 2 (`off` only lowers the mode, so it needs no terminal) when stdin or stdout is not a terminal or `CLAUDECODE` is set, since a pty wrapper can fake a terminal and every Claude Code Bash carries the variable; no deck route, button or MCP tool writes the file. So the CLI refuses an agent, and an agent under auto mode cannot use it to raise its own permissions past the classifier it would be escaping. The guard stops an agent setting an opt-in, not using one: an agent of a session that is not bypassed, in an opted-in repository, can run `pilot start` or press the deck's Start and get a bypassed window, which the stderr line and the window title disclose (L4). The file itself is not protected: an agent that can write `~/.claude/pilot/bypass.json` directly, as any agent of a bypassed session can, opts in whatever repository it names for the user's next start (A3). Rejected: a deck toggle, which a page or an agent could post.
- **A3 What the opt-in covers.** Every agent in an opted-in session runs unclassified: the pilot, the co-pilot, implementers, reviewers, QA and the lander, with their shell commands, file edits, web fetches and deck replies.
  - **Still guarded**: deny rules, and ask rules for the exact commands they match. Among those, present where the install ran and the user has not removed them, are the install's default-branch rules, `scripts/install-permissions.mjs` `DEFAULT_BRANCH_ASK`: `git push origin main`, `git push origin main *` and `git push origin *:main`, the same for `master`, and `gh pr merge` with or without arguments. A matched call prompts in the window, unless `hooks/permission-refuse.js` refuses it first: it refuses a crew agent's prompt, and the pilot session's own while a run is live in its directory, and posts it as a blocked item, so a default-branch push mid-run is denied rather than shown to the user.
  - **Unguarded**: anything no rule names, for example a force-push to a feature branch, a delete outside a worktree, or a `.env` read and sent to a host; a default-branch push the patterns miss (`git push -f origin main`, a flag before the remote, another remote, a bare `git push` on `main`) and a merge through `gh api`; the deck's routes, since any agent of the session can read `deck.secret` and so answer questions or sign off a gate (the secret check keeps out only a caller that cannot read the file); edits to the settings files that hold the deny and ask rules and to `~/.claude/pilot/*`, `bypass.json` among them, which can loosen a later session (whether the current one reloads them was not checked). The trade: the opted-in repository's classifier stops go (its share of the 684 the ledger counted across every repository; `classifier.log` above splits them by repository), and so does the one check on a prompt-injected command. Rejected: shipping deny rules with the opt-in, a permission list against ADR 0196 L1 and outside the ask.
- **L5 The crew inherits the mode.** Claude Code runs every subagent of a bypassed session bypassed, whatever its `permissionMode` says; it is not a choice made here. The co-pilot's rule that a refused call is a blocked step stands: under bypass only a deny or an ask rule refuses.
- **L6 Deny and ask rules stay the guard.** The run writes no permission rule and removes none. They bind each call, not the files that hold them, which a bypassed agent can edit (A3). ADR 0196 L1 keeps its force for crew habits: a crew command auto mode refuses is still fixed by changing the habit, never by a permission.
- **L7 The amendments.** This record amends ADR 0196 L1: a repository the user opts in, by hand in a terminal, is the user's permission decision, not a crew fix. It amends ADR 0035's rejection of `bypassPermissions`: what is bypassed is a window the user opened and watches, never a headless session, which ADR 0039 still bars. ADR 0035 is superseded, so it gains only an "Amended by" line, never an edit of its text.

## Consequences

- In an opted-in repository the classifier no longer stops the crew, and a command auto mode refused runs with no prompt and no `classifier.log` row. What such a session did cannot be undone by `pilot bypass off`, which only makes the next start today's.
- The first bypassed interactive session shows Claude Code's one-time bypass warning, which the user accepts in the window.
- A permission question in an opted-in repository is answered by the deny and ask rules alone; a later run that would loosen one of those rules weighs it as a change to every opted-in repository's only guard, and one a bypassed agent could itself make (A3).
- `pilot bypass` prints `on` or `off` for the current repository and `pilot doctor` lists the opted-in repositories, so the mode is never only in a file nobody reads. The deck's tab looks the same in both modes (A4 of the run's artefact).
- Headless or daemon-started sessions stay out of scope (ADR 0039); this record opens none.
