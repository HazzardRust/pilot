# self-right: small breaks fix themselves, and the short path ends

Ticket `itm_820462de450e` · base `feat/deck-media` (f5cccbc2, with `hazzardrust-pilot` d7933afb merged in), built after `feat/deck-message-events` · ADR NNNN

## Overview

- **What changes**: When something small breaks, such as a failing check, an agent fixes it and lands the fix with no question to you. Larger problems go to the analyst who proposes tickets. The shorter build for small tickets ends.
- **Why**: Small repairs waited on tickets and sign-offs that added nothing. A ticket already built could also sit in the list with nothing saying so.
- **What you'll notice**: A labelled line in Tickets while a repair runs, and one line in Closing reports when it is done. Main still changes only when you merge the release.
- **Can it be undone**: Two-way door. Each repair is one commit that can be reverted, and pausing the deck stops new ones.

## 1. Problem

The user: "something broke? a single agent runs out to fix it", "no confirmation needed", "an automatic path that the user doesnt even need
to see", and "we need it labelled in the tickets section either way". Today a small fix is a ticket: a plan, a run and a Sign off. Red CI on
the pilot branch belongs to nobody. Between 13 and 22 December, 4 of 6 failed runs were on it (`gh run list --limit 400`).

## 2. Spec

Every line is *assumed* until the user confirms it, except 13, which was added on the user's Yes.

| # | Behaviour | Evidence and bar |
| --- | --- | --- |
| 1 | Something small that broke is fixed by one agent, with no question, gate, confirmation or walkthrough. | Run, scratch deck, 1 seeded break: the fix lands, 0 such items posted. |
| 2 | Red CI on the pilot branch, or on a feature branch no crew holds, is noticed within 10 minutes; its failed jobs are re-run once, and still red it starts self-right. A held branch stays its crew's. | Run, a throwaway branch with 1 seeded failing check: green from a self-right commit, 0 user actions. |
| 3 | When its context fills, the agent saves its work and a fresh one carries on, with no limit on hand-offs; 3 starts running with no new commit stop it. | Test: a forced hand-off finishes from the saved commit. Run: 1 live fix across 1 hand-off. |
| 4 | The problem analyst ends on 1 of 2 routes: self-right for a confirmed cause inside line 8's bar, the opportunity analyst past it. | Read: 2 of 2 files state the bar in the same words; 1 case of each worked through. |
| 5 | The short path is gone. A planned ticket of 1 or 2 slices takes the full run (A2). | Test: 0 mentions outside `docs/adr` and `docs/design`; suite green. |
| 6 | A fix lands on the pilot branch only when CI is green on that exact commit and the tests pass on the merge. A fix to a feature branch is pushed before its checks run, since that branch's own PR runs them, and the branch still needs its Sign off to land. Self-right has no command that lands on main. | Run: 1 red seeded fix leaves the pilot branch's sha unchanged and is reported; 1 green one lands; main's sha unchanged in both. |
| 7 | Each finished self-right leaves 1 line in Closing reports: what broke, what changed, the commit. | Look: the line on 2 of 2 clients, web and Rune. |
| 8 | The command, not the agent, checks the bar: at most 100 changed lines in 5 files outside tests, at most 200 in test files, and no protected path. Past it, nothing lands and 1 case goes to the opportunity analyst. | Test: 101 lines refused, 100 taken; 100 plus a 60-line test taken. Run: 0 commits land, 1 case posted. |
| 9 | A ticket being built with no signed plan says so on its Tickets row, in any lane, until it closes. A running self-right shows there as 1 labelled line with nothing to press. | Look: both on 2 of 2 clients (before: the drain-size ticket, PR #281, showed nothing). |
| 10 | (practitioner: on-call engineer) A second agent that did not write the fix reads the diff before it lands (A3). | Run: 1 seeded fix that only deletes the failing assertion is refused. |
| 11 | (practitioner: on-call engineer) No loops: 1 self-right per branch; the same check red within 24 hours of its fix becomes a case; a branch that moved refuses the push. | Test: 3 cases, 1 each. |
| 12 | (practitioner: on-call engineer) Pausing the deck stops self-right: no start and no successor; an agent already running finishes. | Test: paused, 1 seeded red starts 0 agents; resumed, it starts 1. |
| 13 | In Rune's Tickets, the arrow beside `spec` and `threads` is an arrow, not an empty box, shut and open. | Look: Rune, both folds in both states, light and dark: 0 boxes (before: a box beside each). |

### 2.1 Edge cases

| # | Spec | Category | Case | Where it shows | What it says | What they can do next | Slice | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E1 | 2 | repeated | A flaky check passes on its re-run | Closing reports | `Self-right: <check> was flaky on <branch>, green on a re-run` | nothing | S4 | test |
| E2 | 2 | more than one at once | A co-pilot, QA or a landing holds the red branch | nothing: its crew has it | – | nothing | S4 | test |
| E3 | 2 | failure halfway | The host does not answer the CI read | the deck's log | `self-right: checks unread at <sha7>` | the next scan reads again | S4 | test |
| E4 | 11 | more than one at once | Someone pushes to the branch during the fix | Closing reports | `Self-right stopped: <branch> moved to <sha7>` | nothing; the next scan looks again | S3 | test |
| E5 | 8 | at and past a limit | 101 lines outside tests | the agent's output | `over the bar: 101 of 100 lines` | the agent stops and a case is posted | S2 | test |
| E6 | 8 | unsupported input | The fix edits a protected path | the agent's output | `over the bar: <path> is protected` | same as E5 | S2 | test |
| E7 | 3 | interrupted mid-action | The deck restarts while an agent runs | the Tickets line | unchanged | nothing; the live agent is adopted, a dead one restarted | S5 | test |
| E8 | 6 | failure halfway | CI is red on the fix itself 3 times | Closing reports | `Self-right stopped: <check> still red after 3 tries` | the case's proposal | S3 | test |
| E9 | 9 | old data | A prebuilt Rune that does not know the new rows | Rune's Tickets | the tickets as before | update the deck | S6 | look |
| E10 | 1 | empty | `start` is given no problem text | the caller's output | `usage: pilot self-right start --problem <file>` | give a file | S1 | test |
| E11 | 2 | interrupted mid-action | CI goes red while no deck is running | GitHub | its own red mark on the commit, and its failure email if the person has those on; the pilot says nothing | start the deck: it scans at once, not 5 minutes later | S4 | test |
| E12 | 5 | old data | A plan of 1 or 2 slices, signed before this lands, is mid-build | the gate2's refusal, to the agent posting it | `a gate2 with no walkthrough carries the checks table` | the pilot starts a co-pilot, whose QA posts the gate2 | S8 | test |
| E13 | 6 | more than one at once | A Sign off lands on the pilot branch while a fix is landing | the Tickets line | unchanged | nothing; the push is refused and the next tick merges onto the new tip | S3 | test |
| E14 | 1 | more than one at once | A scratch deck holds a copied store that names real repositories | that deck's log | `self-right is off on a scratch deck` | set `PILOT_SELF_RIGHT=1` on it | S1 | test |

None found: 4, 7, 10, 12, no input of their own beyond the rows above; categories tried: empty, repeated, more than one at once.

## 3. Findings

- Headless start: `deck/headless-start.mjs` `startHeadless` fixes the argv; `restricted: true` ignores user, project and local settings, so the user's allow rules (`gh pr *`, `pilot land *`) do not reach the child. Under it the lander runs `Bash(pilot lander *)` and a few verbs (`deck/lander.mjs` `allowFor`, `DENY`).
- Lifecycle to follow: `deck/lander.mjs` `ensureLander`, `landerExited`, `reconcileLanders` (adopt by pid and start time, crash cap 3); daemon tick `deck/daemon.mjs:274-275`.
- Landing: `scripts/sync.mjs` `mergeIntoPilot` tests a merge in a temporary worktree and pushes without force; `scripts/checks.mjs` `checksGate`, `provenTree`. `scripts/land.mjs` takes only `feat/` branches, so it is not the entry.
- CI: `gate.yml` runs on any PR into `*-pilot`, drafts included. `deck/host-github.mjs` calls `gh` synchronously through an allowlist with no `run` verb: a re-run and a log read each need an entry, and every read belongs in a child process.
- Main: `gh api repos/{owner}/{repo}/rulesets/25518896` shows no bypass; the rule needs a PR and `gate (ubuntu-latest)`, with 0 approvals (read by the pilot). It stops a direct push, not `gh pr merge` under the user's login. `branches/hazzardrust-pilot` reads `protected: false`.
- Fix sizes: PR #285 is 8 lines in 3 files, PR #281 is 88 in 5. The bar rests on these 2.
- Short path: `isShortPath` (`deck/items.mjs:563`) is a signed plan of 2 slices or fewer, so it HAS a plan. Work with no plan is the trivial path (`agents/pilot.md:200`) and cases like PR #281, whose record has a started slice and no gate1.
- Short path use: 21 of 58 run records since 1 December have 1 or 2 slices. The cost of a full run against it is not measured: 0 of 59 such records hold agent times.
- Line bar 800: `deck/server-routes.mjs` 797, `deck/items.mjs` 799, `deck/server-tools.mjs` 799 (800 once deck-message-events is merged in), `deck/store-items.mjs` 795; `hooks/context-size-guard.js` is down to 751. New code goes in new files; no route is added.
- Pause: `pauseOf(deck)` in `deck/deck-pause.mjs`, and event names in `hooks/lib/deck-events.js`, both from deck-message-events, signed and not on this base.
- Shared files are listed under §8's table. explorer-any-command (itm_7fbf0370e31f) leaves `deck/headless-start.mjs` unchanged.
- The box: `fold_of` (`deck/rune/src/regions/tickets.rs:363`) draws `▾` and `▸` as text, which Rune's text font lacks (seen by the pilot). The Queue tab draws `icon(&glyphs::CHEVRON_DOWN, …)`, turned while shut (`regions/queue.rs:535`).
- Reports: `postItem` takes a ticketless `report` with no author, and it stays in `reportsOf` after `resolveItem` (probe on a temporary store, both true).
- Waking the pilot: a `from: 'deck'` line on a report is handed to the pilot (`deck/store-runs.mjs:97`, `ownerFilter` line 134), and `noteDeck` writes one. A case uses it; deck-message-events makes it name an event.
- `--restricted` confines the file tools to the working directories and refuses unattended writes to settings, git and tool-configuration files (`claude --help`, 2.1.355). Read, not tried: S1 proves it live, and if Edit is not confined it takes the lander's path rule, `Edit(<root>/**)`, in place of bare Edit and Write.
- Re-run: `gh run rerun <id> --failed` exists and this login has push on the repository (`gh api repos/{owner}/{repo} --jq .permissions`). **unconfirmed**: that it re-runs a pull request's run; not tried, since it writes to GitHub. S4 proves it on the throwaway branch.
- The user's deck stops itself when idle, counting landings and armed defaults only (`deck/daemon.mjs:163` `awakeFacts`), so a running right must count too.
- Every `deck/*.mjs` needs a row in `deck/README.md` (`scripts/test/deck-readme.test.mjs`) and every crew agent a row in `scripts/test/pilot-agents.test.mjs`; both files join otherwise separate slices.

**Seams**

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| `deck/rights.mjs` (new) | `openRight(cause)`, `noteRight(id, event)`, `rightsOf(repo)`, `rightState(events)` | the event log under `<store>/rights/<id>/`, its fold into one state | local-substitutable (files) |
| `deck/self-righter.mjs` (new) | `tickRights(deps)` | which move is next, the reader, the settle child, the closing line and the case, the pause | local-substitutable (spawn) |
| `deck/right-agents.mjs` (new) | `ensureRightAgent(right, role, deps)` | the argv, the brief, adopt by pid and start time, the successor, the cap of 3 | local-substitutable (`startHeadless`) |
| `scripts/self-right.mjs` (new) | `main(argv, seams)`: `start`, `work <op>`, `review <op>` | every git and test step an agent may cause | local-substitutable (git) |
| `scripts/self-right-bar.mjs` (new) | `barOf(git, base, head)` | line and file counts, protected paths | in-process |
| `scripts/self-right-land.mjs` (new) | `settle(right, { git, host })` | one read of CI, `checksGate`, `mergeIntoPilot`, the feature push | true external (host), injected |
| `scripts/self-right-scan.mjs` (new) | `scan(repo, seams)`, `tickScan(deps)` | tips, holders, the re-run, the 24-hour rule, the 5-minute clock | true external (host), injected |
| `deck/view/ticket-marks.mjs` (new) | `ticketMarks(repo, reads)` | which tickets are built with no signed plan, and the lines of running rights, for both clients | in-process |

Deletion test: without `rights.mjs` the log's fold reappears in the tick, the command and 2 views. The bar is its own file so 1 test pins it.
`right-agents.mjs` holds what the fixer and the reader share; without it each move restates the argv, the adoption and the cap.

## 4. Ubiquitous language

- **Right**: one self-right from its cause to landed, stopped or case; a directory of events, never a ticket.
- **Cause**: what started it: a red check with its log, or a confirmed problem's text.
- **Bar**: the limits in spec 8, read from the diff.
- **Protected path**: `.github/`, `.gitlab-ci.yml`, `FULL_TRIGGERS`, `settings*.json`, `.mcp.json`, `.gitattributes`, `hooks/`, migrations, agent instructions (`CLAUDE.md` and `AGENTS.md` anywhere, `.claude/`, `.claude-plugin/`, and `.md` files under the root's `agents/`, `commands/`, `skills/` and `rules/`), the checks CI runs, and the gate, landing and self-right code with what each imports directly; an import of an import, such as `deck/items.mjs`, stays open to a fix.
- **Held branch**: a feature branch whose open ticket has a co-pilot or is concluding.
- **Case**: a right past the bar or out of tries, handed to the opportunity analyst.

## 5. Locked decisions

- **L1** No open shell. The agent gets `Read,Grep,Glob,Edit,Write,Bash,Skill`, `--restricted`, cwd its worktree, and one Bash rule, `pilot self-right work *`; the second reader has no Edit or Write and only `pilot self-right review *` (pilot, on the spec). Rejected: a shell with deny rules, which stop a plain push to main but not `git push --all`. explorer-any-command gives its explorer such a shell, but there the user's reply is the go-ahead; here nobody replies.
- **L2** Enforced against told. Enforced: the agent's commands, the bar, green CI, no forced push, the pilot branch, or the red feature branch itself, as the only push target. Not enforced: running the tests runs code the agent wrote, as the user; it could push, read the deck's secret or merge a PR into main. The lander has the same gap.
- **L3** The deck runs `pilot self-right` from the installed plugin, never from the worktree being fixed. Rejected: whichever copy is nearest, which lets a fix edit its own judge.
- **L4** A right is an append-only event log in its own directory, as landings keep theirs. `start` writes there and the deck's 60 s tick picks it up. The children append events and the deck alone writes the store. Rejected: a field in `deck.json` and a route, since the route file has no lines left and 2 processes would write 1 record.
- **L5** A pilot-branch fix goes up as a draft PR from `fix/self-right-<id>`, so CI judges the exact commit, then `mergeIntoPilot`. A feature-branch fix is pushed to `feat/<slug>` itself after the second reader passes it: that branch's own PR runs CI, and no PR targets a feature branch. Rejected: local tests alone, since some reds were Windows or Linux only.
- **L6** The landing, the scan and the re-run are child processes of the deck, never calls on its main thread (itm_e14fa8db939d). It runs `scripts/self-right-land.mjs` and `scripts/self-right-scan.mjs` by path, so no agent's `pilot self-right` command reaches them. Each reads once and exits; the next tick runs it again. The same holds for git and the process list: with deck-never-blocks in, the tick uses its `offMain` and `readTable` (`deck/off-main.mjs`, `deck/liveness.mjs`), whose suite fails any new blocking call reachable from `deck/daemon.mjs`.
- **L7** The pause from deck-message-events is the off switch (pilot). Its limit: it covers the whole deck, so self-right cannot be off alone. Rejected: a second command.
- **L8** CI logs, branch names, commit messages and problem text reach an agent fenced as data. That is an instruction, not a guarantee; L1 is what holds.
- **L9** Self-right is off on a scratch deck unless `PILOT_SELF_RIGHT=1` is set there. A scratch store can be a copy that names the user's real repositories, and nobody presses anything here to stop it. Rejected: on everywhere, as the lander is, which waits for a press.
- **L10** This supersedes ADR 0168 and amends Gate 2: every ticket still has one, and a self-right, which is not a ticket, does not.

## 6. Assumed decisions

Grilling level: Functionality, *assumed*: the deck took the default after 20 minutes with no answer (itm_8eaf81773a6f); the user did not choose it.

- **A1** A fix lands with no Sign off. Default: yes, land it. Trades: a wrong fix that passes every check is on the pilot branch unseen; on a feature branch it is pushed before its checks run, and that branch's own Sign off still stands. Rejected: one Sign off each. Answer (user): "Yes, land it", pressed on itm_1af9e3455378. Level: functionality.
  Verdict: stands — pressed by the user on itm_1af9e3455378
- **A2** Small new work takes the full run. Trades: more agents on about a third of tickets, cost not measured. Rejected: a light build, which keeps most of the short path; self-right for new work. itm_b51023a889ec: the deck took the default, the user did not answer. Level: functionality.
  Verdict: stands
- **A3** A second agent reads each fix. Trades: one more agent per fix. Rejected: CI and the bar alone. If the user picks "No, one agent", the command itself refuses a fix that removes or edits any line of an existing test file, so it becomes a case (S2); that misses a fault hidden in the code, and sends a fix whose test was wrong to the analyst. itm_1a546dc1788f: the deck took the default, the user did not answer. Level: functionality.
  Verdict: stands
- **A4** The bar is 100 lines in 5 files outside tests, and 200 lines of tests. Trades: rests on 2 fixes; too low sends small fixes to the analyst. Rejected: counting tests in the 100, which rewards leaving them out. The numbers live in one place, `BAR` in `scripts/self-right-bar.mjs`; to change them edit that and the 2 sentences its test compares, in the 2 analysts' files (S7). After 10 fixes, the closing lines and cases show whether it is too tight. itm_785ec367294f: the deck took the default, the user did not answer. Level: functionality.
  Verdict: stands
- **A5** A running right is a line in Tickets, not a ticket. Trades: it cannot be opened or stopped there. Rejected: a ticket per fix, against spec 1. itm_c896eb2ec1b2: the deck took the default, the user did not answer. Level: functionality.
  Verdict: stands
- **A6** No ticket is merged in: itm_0444afbe1457. Level: functionality.
  Verdict: stands
- **A7** The trivial path (one PR, the user's Sign off) stays, labelled `no signed plan`. Trades: 2 light routes remain. Rejected: folding it into self-right, which would take new work. itm_e89b6b6e0208: the deck took the default, the user did not answer. Level: functionality.
  Verdict: stands
- **A8** QA runs on a scratch deck on this machine, plus a throwaway branch and draft PR on GitHub for the CI case, deleted after. Trades: a few CI runs, and the first fix on the real pilot branch comes only after landing. Rejected: the scratch deck alone, which leaves spec 2 unproved. itm_28be115913f8: the deck took the default, the user did not answer. Level: functionality.
  Verdict: stands
- **A9** The scan runs every 5 minutes, only while the deck is up. Trades: a red with no deck running waits for the next start, which scans at once; until then the person sees only GitHub's red mark and its email (E11). Rejected: a CI job that starts agents. Level: technical.
  Verdict: stands
- **A10** (added while building) The idle memory test's limit is taken early from deck-never-blocks S11 (8ec10ede): 96 MB on CI, 104 MB elsewhere. The cause of the rise on Windows is unknown; the base 04a573fa already reads 98.0 to 98.9 MB. Trades: 104 MB could hide a rise this feature causes, so the idle reading is taken before and after S1, and more than 2 MB is raised. Rejected: waiting for deck-never-blocks to land. Level: technical.
  Verdict: stands
- **A11** (added while building) When a landing gives up: only green checks on the fix's own sha land it, so a repository with no CI never lands one; no green CI within 6 hours of the reader's pass is a case; an agent is stopped after 3 hours and a landing pass after 2. Trades: the hours are guesses, and time asleep counts. Rejected: waiting for ever, which holds the branch. Level: technical.
  Verdict: stands
- **A12** (added while building) A problem a person or the analyst reported becomes a case when its agent stops or its branch moves. E4 leaves a moved branch to the next scan, but a scan finds only red CI. Rejected: E4's line alone, which loses the cause. Level: technical.
  Verdict: stands
- **A13** (added while building) The scan reads only branches with an open pull request. Any open ticket naming a branch holds it, except a paused one and a signed one no co-pilot has started. A scratch deck scans only the branch `PILOT_SELF_RIGHT_BRANCH` names, on top of L9. Rejected: every `feat/` branch, 177 of them, whose CI does not run without a pull request. Level: technical.
  Verdict: stands
- **A14** (added while building) "Noticed within 10 minutes" is counted from the end of the CI run, not from the first red job, since GitHub re-runs nothing while a job is still going. In the first live run that was 2 min 18 s after the end and 19 min 39 s after the first red; the fix started 28 min after the end, about 23 of them the re-run. Rejected: starting a fix with no re-run, which spends an agent on every flaky check. Level: functionality.
  Verdict: stands
- red team: `start` through a route would take `deck/server-routes.mjs` past 800 lines once its 2 neighbours land; L4's directory replaced it. A PR from a fix onto a feature branch would break "no PR targets `feat/<slug>`"; L5 pushes instead. Without `FULL_TRIGGERS` in the protected paths a fix could edit `scripts/gate.mjs` and pass its own tests; added.
- red team, S4 to S9: the user's deck would stop as idle while a right waited on CI, so a running right now counts as awake (S1). A scratch deck with a copied store would have started agents on the real repositories (L9). A fix red on CI needs a new agent after the first has exited, so starts are counted per round, not per right (S1, S3). The scan had no owner for its clock; `tickScan` runs it at the deck's start and every 5 minutes (S4). A trivial change has no slices, so spec 9 could not see it: the pilot reports 1 row for it (S9). The short path's removal touched 27 files: cut into code (S8) and wording (S9).

- **A15** (added while building) A fix that touches a link, a submodule, a `.gitattributes` or a path with a non-ASCII character is always a case, and so is one to a file that a link in the base puts at a protected path. Each can change what is read at a protected path without naming it. Trades: a small honest fix in such a file goes to the analyst. Rejected: resolving each one, which has to match every system's rules for names. Level: technical. Verdict: stands.

## 7. Out of scope

The explorer's shell (itm_7fbf0370e31f); GitLab's re-run; protecting the pilot branch at GitHub, which would break `pilot land`; closing L2's gap with a separate login or a sandbox.

## 8. Slices

Width 6; longest stem 3

The 6 are S3, S4, S5, S6, S7 and S9. S1 and S8 start together, once deck-message-events (PR #280, landed on `hazzardrust-pilot` at d65a71a8) is merged into `feat/self-right`: S2 and S4 need its `pauseOf`, S2 its `hooks/lib/deck-events.js`, and S8 edits files it changed. The stem was 5 while every step of a fix edited one file.

| Slice | Spec | Files owned | After | Reviewers |
| --- | --- | --- | --- | --- |
| [S1](slices/S1.md) A reported break gets an agent and a tested fix commit | 1 | `deck/rights.mjs`, `deck/right-agents.mjs`, `deck/self-righter.mjs`, `scripts/self-right.mjs`, `agents/pilot-self-righter.md`, `bin/pilot.mjs`, `deck/daemon.mjs`, `deck/README.md`, `scripts/test/pilot-agents.test.mjs` | – | `pilot:typescript-reviewer` |
| [S2](slices/S2.md) A fix past the bar, or refused by the second reader, becomes a case | 8, 10, 12 | `scripts/self-right-bar.mjs`, `scripts/self-right.mjs`, `deck/self-righter.mjs`, `agents/pilot-self-right-reader.md`, `hooks/lib/deck-events.js`, `scripts/test/pilot-agents.test.mjs` | S1 (`scripts/self-right.mjs`) | `pilot:typescript-reviewer` |
| [S3](slices/S3.md) A green fix lands and leaves its line | 6, 7, 11 | `scripts/self-right-land.mjs`, `deck/self-righter.mjs` | S2 (`deck/self-righter.mjs`) | `pilot:typescript-reviewer` |
| [S4](slices/S4.md) Red CI starts a fix by itself | 2, 11, 12 | `scripts/self-right-scan.mjs`, `deck/host-github.mjs`, `deck/daemon.mjs` | S2 (the `ended` event's line and case), S13 (`deck/daemon.mjs`) | `pilot:typescript-reviewer` |
| [S5](slices/S5.md) A fix survives a full context and a deck restart | 3 | `deck/right-agents.mjs`, `deck/lander.mjs`, `hooks/context-size-guard.js`, `hooks/lib/guard-advice.js`, `hooks/stop-gate.js` | S1 (`deck/right-agents.mjs`) | `pilot:typescript-reviewer` |
| [S6](slices/S6.md) Tickets shows a running fix and work with no signed plan | 9, 13 | `deck/view/ticket-marks.mjs`, `deck/view/tickets.mjs`, `deck/ui/render-rail.mjs`, `deck/ui/deck.css`, `deck/rune/src/regions/tickets.rs` | S1 (`rightsOf`), S8 (`deck/view/tickets.mjs`) | `pilot:typescript-reviewer`, `pilot:rust-reviewer` |
| [S7](slices/S7.md) The problem analyst picks self-right or a case | 4, 8 | `agents/pilot-problem-analyst.md`, `agents/pilot-opportunity-analyst.md`, `skills/problem-analysis/SKILL.md`, `skills/pilot-problems/SKILL.md` | S2 (`BAR`) | `pilot:typescript-reviewer` |
| [S8](slices/S8.md) The deck no longer treats a small plan differently | 5 | `deck/items.mjs`, `deck/lanes.mjs`, `deck/gate2-evidence.mjs`, `deck/gate2-answer.mjs`, `deck/view/tickets.mjs`, `deck/ui/render-rail.mjs`, `deck/ui/deck.css`, `deck/rune/src/regions/tickets.rs`, `hooks/session-handoff.js`, their tests | – | `pilot:typescript-reviewer`, `pilot:rust-reviewer` |
| [S9](slices/S9.md) No instruction mentions the short path, and Gate 2 names self-right | 1, 5, 9 | `agents/pilot.md`, `rules/vertical-execution.md`, `docs/OPERATING.md`, `deck/README.md`, `skills/pilot-ci`, `pilot-concluding`, `pilot-slices` and `pilot-walkthrough` (each `SKILL.md`), `fixtures/verdicts/architecture.md`, their tests | S2 (`scripts/test/pilot-agents.test.mjs`) | `pilot:typescript-reviewer` |
| [S10](slices/S10.md) Idle memory limit: 96 MB on CI, 104 MB elsewhere (added) | – | `deck/test/daemon-rss.test.mjs` | – | `pilot:typescript-reviewer` |
| [S11](slices/S11.md) The new agent and its store files pass the whole-tree tests (added) | – | the archive's store file list, `scripts/test/shell-rules.test.mjs`, `scripts/test/agents-worktrees.test.mjs` | – | `pilot:typescript-reviewer` |
| [S12](slices/S12.md) Rune shows a closing report's whole line (added) | 7 | `deck/rune/src/regions/reports.rs` | S9 | `pilot:rust-reviewer` |
| [S13](slices/S13.md) The deck never waits on a self-right's git or process reads (added) | – | `deck/daemon.mjs`, `deck/server-routes.mjs`, `scripts/gate.mjs`, `deck/self-righter.mjs`, `deck/right-agents.mjs` | S3 (`deck/self-righter.mjs`), S5 (`deck/right-agents.mjs`) | `pilot:typescript-reviewer` |
| [S14](slices/S14.md) An ended fix leaves nothing behind, and only a measured, finished one is read and landed (added) | – | `scripts/self-right-land.mjs`, `deck/self-righter.mjs`, `deck/right-agents.mjs`, `deck/rights.mjs`, `scripts/self-right-scan.mjs`, `deck/daemon.mjs`, `deck/host.mjs`, `deck/host-github.mjs` | S4 (`scripts/self-right-scan.mjs`), S13 (`deck/right-agents.mjs`) | `pilot:typescript-reviewer`, `pilot:security-reviewer` |

New test files are in the slice files. Files shared with runs not yet landed:

| Run | Shared files | Order |
| --- | --- | --- |
| deck-message-events | `agents/pilot.md`, `bin/pilot.mjs`, `deck/items.mjs`, `deck/lanes.mjs`, `deck/lander.mjs`, `deck/ui/deck.css`, `deck/README.md`, `hooks/lib/deck-events.js` | landed (d65a71a8); merged into `feat/self-right` before S1 and S8 start |
| deck-never-blocks | `deck/daemon.mjs` (S1, S4), `deck/lander.mjs` (S5), `deck/README.md` | not needed first; whichever lands second moves the tick's blocking calls to `offMain` (L6). It keeps `landerOwner`'s signature for S5 |
| explorer-any-command | `deck/README.md` | any |

## 9. Acceptance evidence

1. On a scratch deck, a seeded break shows a labelled line in Tickets, then lands, then shows its line in Closing reports, with 0 items posted to the user.
2. A throwaway branch with a seeded failing check goes green from a self-right commit.
3. A 101-line fix, a fix that deletes the failing assertion, and a fix with red CI each land nothing.
4. One live fix finishes across a hand-off.
5. The analyst's 2 routes, 1 case of each.
6. A ticket built with no signed plan says so on its row, on the page and in Rune, where the fold arrows are arrows.

## 10. Status table

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 1 |
| S2 | planned | – | – | – | S1 | 8, 10, 12 |
| S3 | planned | – | – | – | S2 | 6, 7, 11 |
| S4 | planned | – | – | – | S2, S13 | 2, 11, 12 |
| S5 | planned | – | – | – | S1 | 3 |
| S6 | planned | – | – | – | S1, S8 | 9, 13 |
| S7 | planned | – | – | – | S2 | 4, 8 |
| S8 | planned | – | – | – | – | 5 |
| S9 | planned | – | – | – | S2 | 1, 5, 9 |
| S10 | planned (added) | – | – | – | – | – |
| S11 | planned (added) | – | – | – | – | – |
| S12 | planned (added) | – | – | – | S9 | 7 |
| S13 | planned (added) | – | – | – | S3, S5 | – |
| S14 | planned (added) | – | – | – | S4, S13 | – |
| feature | planned | feat/self-right | – | – | S1-S14 | 1-13 |
