# bypass-opt-in: `pilot start` can launch with permissions bypassed, opted in per repository

## Overview

- **What changes**: `pilot bypass on`, typed in a terminal inside a repository, opts that repository in on this machine. Then `pilot start` and the deck's Start open the pilot there with `--permission-mode bypassPermissions` and say so. `pilot bypass off` takes it back. Other repositories start as today.
- **Why**: Over 30 days the classifier stopped the crew 684 times (620 no verdict, 64 refused), 57% of 1190 stopper events; the blocked steps behind them waited up to 13020 of 40755 ledger minutes.
- **What you'll notice**: in an opted-in repository the window reads `pilot (bypassed)` and a command auto mode refuses runs. Elsewhere nothing changes.
- **Can it be undone**: Two-way door per repository; a revert removes the command. What a bypassed session did cannot be undone, so only the user can opt in.

## 1. Problem

The user's sessions lose time to auto-mode classifier stops: refusals of calls they would have allowed, and far more often no verdict at all. They want `pilot start` to launch Claude Code with permissions bypassed, as an opt-in set per repository, since their two decks (`pilot`, `electrical-sales`) have different needs. A repository that never opted in starts as today. ADR 0035 rejected bypass for sessions nobody watches and ADR 0196 L1 says "Habits change, permissions do not", so the run first counts what share of stops are the classifier's, then amends those records with what the count showed and what the opt-in covers.

## 2. Spec

| # | Behaviour | Evidence | Bar |
| --- | --- | --- | --- |
| 1 | The stopper ledger's share of classifier stops (C4 no verdict, C8 refused) is counted and quoted. | `pilot stoppers --from 2026-11-05T00:00:00Z --to 2026-12-05T23:59:59Z`, output in §3 and in the ADR | C4+C8 684 of 1190 events (57%), 572 of 40755 min (1.4%) direct; with `--blocking`, 230 `Blocked:` items waited 13020 min (32%), the downstream cost's upper bound; measured at design, 2026-12-05 |
| 2 | In an opted-in repository `pilot start` and the deck's Start open the pilot bypassed. | test: `startArgs` argv ends with `--permission-mode bypassPermissions`; run: scratch session in an opted-in scratch repo shows bypass on its status line, and a command auto mode refused (a C8 row from `classifier.log`) runs | flag present once; 0 prompts, 0 new `classifier.log` rows for that repo |
| 3 | The opt-in is per repository: opting in one leaves another on today's mode. | test: two temp repos, one opted in; run: the other's session shows auto | 0 `--permission-mode` words in the other's argv |
| 4 | A repository that never opted in starts exactly as today. | test pins the full argv for a repo with no opt-in and for a machine with no opt-in file | argv identical to the base's, element for element |
| 5 | ADR 0035 and ADR 0196 L1 are amended by the run's ADR, which quotes spec 1 and says what the opt-in covers (A3). | the ADR diff | exactly 1 "Amended by ADR NNNN" line in each of 0035 and 0196; 0 other changed lines in 0035 |
| 6 | *(implied)* An opted-in start is visible: `pilot start` prints `pilot start: permissions bypassed in <repo>` on stderr and the window is titled `pilot (bypassed)`. *practitioner: security engineer, a mode you cannot see is a mode you forget* | test on stderr and on the spawned words; look at the window | 1 line; title exact |
| 7 | *(implied)* `pilot bypass` prints `on` or `off` for the current repository; `pilot bypass off` removes the opt-in and the next start is today's. `pilot doctor` lists the opted-in repositories. | 4 CLI tests; doctor test | `off` then start: spec 4's argv |
| 8 | *(assumed, A2)* Only the user sets it: `pilot bypass on` refuses without an interactive terminal or with `CLAUDECODE` set (a pty wrapper can fake a TTY), so no agent's Bash can opt a repository in; no deck route or MCP tool sets it. | test: non-TTY run and TTY with `CLAUDECODE=1` each exit 2, opt-in file byte-identical | exit 2; sha256 unchanged |

## 3. Findings

- `deck/session.mjs:114` `openPilot(repo, deps)`: the one window builder, behind `pilot start` (`bin/pilot.mjs:319`) and the deck's Start route (`deck/server-routes.mjs:380`, `startSession`). Spawns `cmd /d /c start "pilot" "<claude>" …args` with `windowsVerbatimArguments`; words holding `"`, `%`, `!` are refused.
- `deck/run-env.mjs:77` `startArgs(reach, { settingsFile, home, env })` → `[--add-dir <root>] --agent pilot:pilot --settings <file>`. No `--permission-mode` today: the mode is Claude Code's own default (the user's `settings.json` sets no `defaultMode`). The settings file `~/.claude/pilot/start-settings.json` is **one file rewritten on every Start**, shared by every repository, so a per-repository mode cannot live in it (two Starts would race). Off Windows `pilot start` prints the same argv (`bin/pilot.mjs:333`).
- Headless or daemon-started sessions: none. ADR 0039 removed `deck/launch.mjs`'s launcher ("the daemon starts no session"); the file left is unrelated. `pilot run`/`/clear` chaining keeps the session's own mode.
- Nearest pattern: `scripts/reach.mjs` + `~/.claude/pilot/reach.json` + `pilot reach`: one machine-local file, one reader module, one CLI verb.
- `deck/items.mjs` `sameRepo`: the deck's path comparison (case, slashes).
- Claude Code docs, read 2026-12-05 (code.claude.com/docs/en/…):
  - permission-modes: `claude --permission-mode bypassPermissions` starts bypassed; an interactive session shows a one-time warning dialog, accepted once (sets `skipDangerousModePermissionPrompt`). "Deny rules block in every mode, including `bypassPermissions`." "Allow rules have no effect in `bypassPermissions`." Tools matched by an explicit ask rule are among the "actions no mode auto-approves", which "even in `bypassPermissions` mode … end in a prompt or a denial". Protected paths (`.git`, `.claude`): "Allowed".
  - permission-modes/settings: "`permissions.defaultMode` values `auto` and `bypassPermissions` don't take effect from project or local settings" (since 2.1.257). A tracked or local project file cannot carry the opt-in.
  - sub-agents: "When the main conversation is in `bypassPermissions` … your subagent runs in that same mode and Claude Code ignores the `permissionMode` you set." Plugin subagents ignore `permissionMode` frontmatter anyway.
- The user's settings keep the install's `DEFAULT_BRANCH_ASK` ask rules (`scripts/install-permissions.mjs:110`: push to `main`/`master`, `gh pr merge`), so under bypass those still prompt in the window, and a crew agent's prompt is refused by `hooks/permission-refuse.js`.
- `classifier.log`, 2026-11-05..12-05, by repo: `pilot` 552 no-verdict / 38 refused; `electrical-sales` 120 / 23. No-verdict is the co-pilot's and pilot's most (243, 189). Ledger minutes undercount: C4/C8 take only gaps under 10 min, and a C1 wait caused by a blocked step is not attributed.
- Spec 1's output, verbatim:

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

The last two lines are the same window with `--blocking`. A `Blocked:` item is a blocked step, posted by the `PermissionDenied` hook (`hooks/permission-denied.js`) or by the co-pilot for a refused call, so its wait is the classifier's downstream cost: 13020 of C1's 23019 min. An upper bound: a blocked step can have another cause, and the replay does not split them.

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Bypass opt-in (`scripts/bypass.mjs`, new) | `repoToplevel(dir)`, `bypassedToplevel(dir, { home })`, `isBypassed(dir, { home })`, `setBypass(dir, on, { home })`, `bypassedRepos({ home })`, `main(argv, io)` | the file's shape and atomic write, the repository key, the TTY guard | local-substitutable (temp home) |
| Start argv (`deck/run-env.mjs`) | `startArgs(reach, { settingsFile, home, env, repo })` | whether the flag is added | in-process |
| Window builder (`deck/session.mjs`) | `openPilot(repo, deps)` | title and argv for the repo | true external (spawn), injected `spawn` |

Deletion test: delete `scripts/bypass.mjs` and the key rule and file shape reappear in `startArgs`, the CLI and the doctor row, so it earns its keep. `startArgs` already concentrates the argv; it gains one option, no fold. No fold slice.

## 4. Ubiquitous language

- **Opt-in**: one repository's record in `~/.claude/pilot/bypass.json` that its starts are bypassed.
- **Repository key**: `git rev-parse --show-toplevel` of a directory, compared with `sameRepo`.
- **Bypassed start**: a `pilot start` or deck Start whose argv carries `--permission-mode bypassPermissions`.
- **Today's argv**: the argv `startArgs` returns at the base, which a repository without an opt-in keeps.

Run-local; none goes to `GLOSSARY.md` (its count pin is red at the base, itm_96c3b30ba09c).

## 5. Locked decisions

- **L1** Grilling depth is **every** (user, itm_d7b5f2c95d8c): each decision reaches the user as an item; Gate 1 is a walk.
- **L2** The mode goes on argv as `--permission-mode bypassPermissions`, appended by `startArgs` when the repo has an opt-in. Rejected: `defaultMode` in `start-settings.json` (one shared file, rewritten per Start: two repos race); `defaultMode` in the repo's `.claude/settings*.json` (Claude Code ignores bypass there since 2.1.257); `--dangerously-skip-permissions` (same mode, a less greppable name).
- **L3** No opt-in, no change: `startArgs` adds nothing, not even `--permission-mode auto`, so the mode stays whatever Claude Code and the user's settings make it today (spec 4). Rejected: pinning `auto` explicitly (changes today's sessions, outside the ask).
- **L4** Both doors, one rule: `pilot start` and the deck's Start both reach `openPilot` → `startArgs`, so both honour the opt-in, and the off-Windows printed line too. Rejected: `pilot start` only (two doors to one repo that start in different modes).
- **L5** The crew inherits the mode: Claude Code runs every subagent of a bypassed session bypassed and ignores `permissionMode` (docs, §3). Not a choice; disclosed in the ADR and under A3. The co-pilot's "a refused call is a blocked step" rule stays: nothing refuses under bypass but deny and ask rules.
- **L6** Deny and ask rules stay the guard: the run writes no permission rule and removes none (ADR 0196 L1 keeps its force for crew habits). The install's default-branch ask rules still prompt under bypass (docs, §3).
- **L7** The run's ADR is `docs/adr/NNNN-bypass-opt-in.md` (ADR NNNN, numbered at landing): it amends ADR 0196 L1 (a user's per-repository opt-in is not a crew fix) and ADR 0035's rejection (a watched window the user opened, never a headless one; ADR 0039 still bars those), quoting spec 1. 0035 is superseded, so it gains only the "Amended by" line, never an edit of its text.
- **L8** Nothing a Gate 1 sign-off needs lives only in a slice file.
- **L9** Base `feat/handoff-trace` (cdd453aa), as `pilot base` printed; it follows its base by `git merge`, never a rebase of a pushed branch.

Walk L2–L9 (itm_6a267312282b L2, itm_7faee68defa6 L3, itm_fdb74966e8f2 L4, itm_5e1ecab27354 L5, itm_d16bb22a594e L6, itm_555addbbabc5 L7, itm_9a2599d58496 L8, itm_0c4dd9c93b74 L9): each closed by the deck's 20-minute timer with "Keep", not answered by the user. Sign off is where they are accepted or overturned.

## 6. Assumed decisions

- **A1** (spec 3, security, itm_fad4b69efc5a) Where the opt-in lives: **`~/.claude/pilot/bypass.json`, machine-local, keyed by repository key**, written only by `scripts/bypass.mjs`. Trade: per machine (a second device opts in again); a worktree of an opted-in repo is its own key, so a session started in a worktree stays on today's mode. Rejected: a tracked file (a clone or pull could opt the user in; Claude Code ignores it anyway); `.claude/settings.local.json` (ignored for bypass; would cover every `claude` in the dir); deck.json (needs the daemon up; the deck has write routes).
  Not answered: the deck's timer closed itm_fad4b69efc5a as Assumed after 20 min with no reply; the default stands until the pilot's verdict.
  Verdict: stands — asked twice, closed on the deck's timer both times with the default; no recorded preference of the user's speaks against a machine-local file
- **A2** (spec 8, security, itm_11a7cc8eb0be) Who sets it: **only `pilot bypass on` in an interactive terminal** (`off` only lowers, so it needs no terminal); `on` refuses when stdin or stdout is not a TTY or `CLAUDECODE` is set (a pty wrapper can fake a TTY; every Claude Code Bash carries the variable), and no deck route, button or MCP tool writes it. Trade: the user types it once per repo in a terminal. Rejected: a deck toggle (a page or agent could post it); no guard (an agent's `pilot bypass on` would raise its own permissions, judged only by the classifier it is escaping).
  Not answered: the deck's timer closed itm_11a7cc8eb0be as Assumed after 20 min with no reply; the default stands until the pilot's verdict.
  Verdict: stands — closed on the deck's timer with the default; a terminal-only guard is the one path no queued ticket or deck route opens to an agent
- **A3** (spec 2, 5, security, itm_d6cc4b62b23a) What the opt-in covers: **every agent in that session, unclassified**: implementer, QA, lander, web fetches, deck replies. Left as guards: deny rules, and ask rules for the exact commands they match (the default-branch push prompt, where the install ran and the user has not removed it); the crew-refuse hook only turns a matched prompt into a blocked item. Unguarded: anything no rule names, e.g. a force-push to a feature branch, a delete outside a worktree, a read of a `.env` sent to a host; the deck's routes, since any agent of the session can read `deck.secret`; the files holding the rules and `bypass.json` (ADR NNNN A3). Trade: the 684 stops go for that repo; so does the one check on prompt-injected commands. Rejected: adding deny rules with the opt-in (a permission list, against ADR 0196 L1 and out of the ask).
  Not answered: the deck's timer closed itm_d6cc4b62b23a as Assumed after 20 min with no reply; the default stands until the pilot's verdict.
  Verdict: stands — closed on the deck's timer with the default; shipping deny rules would overturn ADR 0196 L1, outside the ask
- **A4** (spec 6, 7, itm_869e3d9f2883) Whether the deck shows the mode: **no Rune change**; the window title, `pilot start`'s stderr line and a `pilot doctor` row show it. Trade: the deck tab looks the same in both modes. Rejected: a tab mark on Rune (a Rust slice and a tab field, +1 slice).
  Not answered: the deck's timer closed itm_869e3d9f2883 as Assumed after 20 min with no reply; the default stands until the pilot's verdict.
  Verdict: stands — no queued Rune ticket touches the tab, and a tab mark would add a Rust slice
- red team: walked S1's first behaviour against `deck/session.mjs:133`: the title word is `'"pilot"'`, a constant; `(bypassed)` holds no `"`, `%` or `!`, so `requireOnTheLine` stays unneeded for it, but the reviewer checks `cmd start`'s title quoting with a space. S1 owns `session.mjs`.
- red team: `openPilot`'s `repo` for the deck Start is the tab's stored spelling, for `pilot start` the cwd, which may be a subdirectory. Both go through `repoToplevel` (toplevel), so a subdirectory start of an opted-in repo is bypassed and a non-git directory is never (`repoToplevel` → null → no flag). Pinned in S1 behaviour 3.
- red team: `startArgs` is called in tests with no `repo` (`deck/test/start-session.test.mjs:305,312`). An absent `repo` must mean no flag, so existing tests stay green unedited (spec 4).
- red team: S2 and S1 both write `scripts/bypass.mjs` and `bin/pilot.mjs`: S2 after S1. S3 owns docs only: parallel.

## 7. Out of scope

- Any headless or daemon-started session (ADR 0039).
- Permission rules: no allow, deny or ask rule added or removed; no change to `autoMode` lines.
- A Rune tab mark (A4); a per-agent mode; an expiry on the opt-in.
- The co-pilot's `permissionMode: dontAsk` frontmatter, which Claude Code ignores for plugin agents (a finding, reported, not fixed here).

## 8. Slices

Width 2; longest stem 2

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | An opted-in repository starts bypassed, and says so | 2, 3, 4, 6, 8 | `scripts/bypass.mjs` (new), `deck/run-env.mjs`, `deck/session.mjs`, `bin/pilot.mjs`, `scripts/test/bypass.test.mjs` (new), `deck/test/start-bypass.test.mjs` (new) | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S1](slices/S1.md) |
| S2 | `pilot bypass` reports and reverts; the doctor lists opt-ins | 7 | `scripts/bypass.mjs`, `bin/pilot.mjs`, `deck/doctor.mjs`, `deck/doctor-bypass.mjs` (new), `scripts/test/bypass-off.test.mjs` (new), `deck/test/doctor-bypass.test.mjs` (new) | S1 (`scripts/bypass.mjs`, `bin/pilot.mjs`) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S2](slices/S2.md) |
| S3 | The ADR records the count and what the opt-in covers | 1, 5 | `docs/adr/NNNN-bypass-opt-in.md` (new), `docs/adr/0196-crew-refusals.md`, `docs/adr/0035-the-daemon-may-start-headless-sessions.md`, `docs/adr/README.md` | – | `pilot:security-reviewer` | [S3](slices/S3.md) |

S1 is the walking skeleton: `pilot bypass on` in a terminal → `bypass.json` → `startArgs` → the window, bypassed.

## 9. Acceptance evidence

From the `feat/bypass-opt-in` worktree, on a scratch deck and two scratch git repos, never the user's deck on 4321:

1. In scratch repo A, in a terminal: `node <wt>/bin/pilot.mjs bypass on` → `on`; piped (`echo | node … bypass on`) → exit 2 (spec 8).
2. `node <wt>/bin/pilot.mjs start` in A: stderr `pilot start: permissions bypassed in <A>`, a window titled `pilot (bypassed)`, Claude Code's one-time bypass dialog on first use (user accepts), the status line shows bypass (spec 2, 6).
3. In that session, a command `classifier.log` shows auto mode refused runs with no prompt; `classifier.log` gains 0 rows for A (spec 2).
4. The same in scratch repo B (no opt-in): no stderr line, title `pilot`, the session starts in today's mode (spec 3, 4).
5. `pilot bypass off` in A, `pilot bypass` → `off`, start again → today's mode; `pilot doctor` lists A only while on (spec 7).
6. The ADR diff quotes spec 1's numbers (spec 1, 5).

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 2, 3, 4, 6, 8 |
| S2 | planned | – | – | – | S1 | 7 |
| S3 | planned | – | – | – | – | 1, 5 |
| bypass-opt-in | planned | feat/bypass-opt-in | – | – | S1, S2, S3 | 1-8 |
