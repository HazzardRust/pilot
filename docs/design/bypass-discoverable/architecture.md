# bypass-discoverable: the bypass opt-in is named where a user meets the pilot

## Overview

- **What changes**: the install report, the README, `pilot start`, `pilot doctor` and auto-mode `Blocked:` items name `pilot bypass on` and its cost. Each repository hears it once per place. A repository that chose on or off never hears it again.
- **Why**: `pilot bypass on` shipped, but nothing pointed to it. A user could not know to ask for it.
- **What you'll notice**: one stderr line on your first `pilot start` in a repository. One line in `pilot doctor`. One line on the first auto-mode `Blocked:` item there.
- **Can it be undone**: Two-way door. A revert removes the lines; the once-told marker is a small store file nothing else reads.

## 1. Problem

`pilot bypass on` opts a repository out of auto mode's classifier (ADR 0268), but no surface says it exists: not the Install prompt's report, not `pilot start`, not `pilot doctor`, and the pilot has no leave to mention it when auto mode refuses a crew step. The user: "i as a user wouldnt have even known to ask for this option." Pathways must exist, and the pilot may raise it, while only the user can turn it on.

## 2. Spec

| # | Behaviour | Evidence | Bar |
| --- | --- | --- | --- |
| 1 | The Install prompt's step-10 report and the README name `pilot bypass on`, what it does, its cost (deny and ask rules still bind; nothing else checks the crew's calls), and that only the user types it. | `docs/INSTALL.md` step 10 and README diff; a pin greps both | `pilot bypass on` in each, 1 cost clause each |
| 2 | `pilot start` in a repository never told prints one stderr hint naming `pilot bypass on` and its cost; a second start prints none; an opted-in repo, or one that ever ran `pilot bypass on`/`off`, gets none. | test on `bypassHint` and `start`; seen live on one scratch start | 1 line, then 0; 0 for opted-in and on/off repos |
| 3 | `pilot doctor`'s `bypass opt-ins` row carries a step for the current repository: `on` or `off` and the command that changes it. | test on `bypassRow` for an opted-in and a plain repo | 1 step line; `pilot bypass off` for on, `pilot bypass on` for off |
| 4 | An auto-mode denial posted as `Blocked:` (sources `denied`, `no-verdict`) carries the hint line once per repository; a refusal by an ask rule (`refused`) never does, nor does an opted-in repo or one that ran `pilot bypass on`/`off` (*assumed* A6). The pilot's own question for a refused file edit may carry the line, through `pilot bypass hint blocked`, under the same once. | test on `postBlocked`: first item has the line, second not, a `refused` one never; `agents/pilot.md` diff | 1 then 0; pilot pin 7701 holds (7543.5 at design) |
| 5 | The pilot never turns bypass on: the terminal-only guard is unchanged and no new code writes `bypass.json`. | `scripts/test/bypass.test.mjs` green unedited; grep: `setBypass` callers unchanged | 0 edits to the A2 tests; 0 new `setBypass` callers |
| 6 | *(assumed, A2)* The hint names this repository's auto-mode stops in `classifier.log` over the last 30 days, when there are any. *practitioner: security-UX designer (git's `advice.*`): a cost is weighed against a measured gain, at the moment it is paid* | test with a seeded log: count in the line; none with an empty log | exact count; no number at 0 |
| 7 | *(found issue)* `docs/INSTALL.md` tells the user to start with `pilot run`, which prints `there is no "run" command`; every mention becomes `pilot start`. | grep | 0 `pilot run` in `docs/INSTALL.md` (10 lines at design) |

## 3. Findings

- `scripts/bypass.mjs`: the one reader and writer of `~/.claude/pilot/bypass.json`; `repoToplevel`, `bypassedToplevel`, `isBypassed`, `setBypass`, `main` (`on` refuses exit 2 without a TTY or with `CLAUDECODE`, ADR 0268 A2).
- `bin/pilot.mjs:331-367` `start`: prints the slugs warning and `pilot start: permissions bypassed in <top>` on stderr; `home` injectable. `bin/pilot.mjs:385` routes `bypass` to `bypassMain`. Help lines 104-111.
- `deck/doctor-bypass.mjs` `bypassRow({ home })`: names every opted-in repo machine-wide, never this one; called at `deck/doctor.mjs:727` with no `cwd`, though `cwd` is in scope there.
- `hooks/permission-denied.js` posts a pilot lane's auto-mode denial through `hooks/lib/blocked.js` `postBlocked`; `itemFor` builds the body. `permission-refuse.js` posts ask-rule prompts as source `refused`: bypass lifts no ask rule, so those get no hint. Hooks are CommonJS and load ESM by `await import(...)` (`permission-denied.js:89`).
- Hook tests (`hooks/test/permission-denied.test.js`) run on the real home: no HOME redirect there, unlike `deck/testUtils.mjs:31`.
- One-time notice pattern: store markers `defender-advised.json` (`deck/doctor.mjs:301`), `exported-noticed.json` (`deck/exported.mjs:14`).
- `deck/classifier-log.mjs` `readRefusals({ dir })`: entries `{ when, repo, verdict, ... }`, trimmed to `MAX_LINES` (234 KB on this machine).
- Pins: `scripts/test/measure-prompt.test.mjs:108` pilot own share ≤ 7701 (7543.5 now); `deck/test/start-bypass.test.mjs:116` asserts a plain repo's start stderr `doesNotMatch /bypassed/`.
- `docs/INSTALL.md` step 10 (line 358) is the install's report; it and 9 other lines say `pilot run`.

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Bypass opt-in (`scripts/bypass.mjs`) | existing + `mainCheckout(dir)`, `bypassHint(dir, where, { home, logDir, now })`, `recordHint(dir, where, { home })`, `main(['hint', where], io)` | the main-checkout key, the told marker's shape and atomic write, the opted-in and on/off checks, the classifier count, the hint's wording | local-substitutable (temp home, temp log dir) |
| Doctor bypass row (`deck/doctor-bypass.mjs`) | `bypassRow({ home, cwd })` | this repository's state and its command | local-substitutable |
| Blocked item (`hooks/lib/blocked.js`) | `postBlocked(step, deps)` with `deps.home` | whether the hint line is added, recorded only after the post lands | local-substitutable (stub deck, temp home) |

Deletion test: deleting `bypassHint` puts the opted-in check, marker and wording in three callers (start, hook, CLI), so it earns its keep; `doctor-bypass.mjs` exists for doctor's line bar (ADR 0268 run) and stays; no fold slice.

## 4. Ubiquitous language

- **Bypass hint**: the one line naming `pilot bypass on`, what it does and its cost.
- **Told**: a repository has been shown the hint at one pathway, or has run `pilot bypass on`/`off`.
- **Pathway**: a place the hint can appear: `start` or `blocked`.
- **Auto-mode denial**: a `Blocked:` item of source `denied` or `no-verdict`; not `refused`.

## 5. Locked decisions

- **L1 `bypass.json` keeps its one writer.** The told marker is its own store file, `~/.claude/pilot/bypass-told.json` `{ repos: [{ repo, where, at }] }`, keyed by the main checkout (the repository of `git rev-parse --git-common-dir`, per A3's verdict) so every worktree of a repository shares one mark, written by `scripts/bypass.mjs` only. Rejected: a field in `bypass.json`, which would make `pilot start` and a hook writers of the trust file (ADR 0268 A1, A2).
- **L2 No hint on an ask-rule refusal.** Bypass lifts no ask rule, so naming it there misleads. Rejected: every `Blocked:` item.
- **L3 Read, then record.** `bypassHint` only reads; the caller records once the line is shown, so a failed post does not use the hint up. Rejected: one take-and-record call, which a failed post would burn.
- **L4 Fails open.** No repository, an unreadable marker or log, a missing deck: no line, nothing thrown; the start and the post go on unchanged.
- **L5 The wording never says "bypassed".** Only a bypassed start prints that word (`start-bypass.test.mjs:116`), so the hint says `pilot bypass on`. Rejected: editing that pin.
- **L6 The pilot names, never sets.** `agents/pilot.md` gains one clause: a refused file edit's question adds what `pilot bypass hint blocked` prints. The pilot runs no `pilot bypass on`; the guard is ADR 0268 A2's.
- The run's ADR, `docs/adr/0272-bypass-discoverable.md`, records L1-L6 and A1-A6.

## 6. Assumed decisions

Grilling depth: forks, *assumed* (itm_115c339ffe70 closed by the deck's default, no answer).

- **A1** Once per pathway, not once in total (itm_9c8bb9473de4). Default: start and blocked each tell once. Trade: up to two mentions per repo. Rejected: once total, where the start hint would use up the refusal moment.
  Verdict: stands — assumed: once per pathway, itm_9c8bb9473de4 open
- **A2** The hint carries this repo's `classifier.log` count, last 30 days, when above 0 (itm_ab0f98d0bb1c). Trade: one read of a log under 300 KB at start; the count includes no-verdicts that re-ran, and a worktree's rows key elsewhere. Rejected: a plain hint.
  Verdict: stands — assumed: the hint carries the 30-day classifier.log count when above 0, itm_ab0f98d0bb1c open
- **A3** The marker is `bypass-told.json` in the pilot's store (L1), keyed by git toplevel like `bypass.json`; a worktree is its own key and is told once itself. Rejected: the deck's store, which needs the daemon.
  Verdict: overturned: every crew slice runs in its own worktree, where the blocked pathway fires, so a toplevel key tells once per slice worktree, not once per repository; key the told marker by the main checkout (the git common dir's repository) so a run's worktrees share one mark
- **A4** Spec 4 runs through the hook and the pilot both (itm_4a803332a644, posted by `main`). Default "Hook + pilot". Rejected: the pilot's prompt only, which never sees crew Bash denials and keeps no record across sessions.
  Verdict: stands — assumed: Hook + pilot, itm_4a803332a644 open
- **A5** QA runs on this machine, a throwaway repo and an isolated pilot home (itm_880d947539b5, posted by `main`). Rejected: the user's own repo and home.
  Verdict: stands — assumed: throwaway repo + isolated home, itm_880d947539b5 open
- **A6** `pilot bypass on` or `off` marks the repository told for both pathways, so a repo that chose never sees the hint again. Trade: a user who turned it off cannot be re-told. Rejected: telling an opted-out repo at its next refusal.
  Verdict: stands — the ticket's line 2: a repository that chose gets none
- A3's verdict: the marker and the classifier count key by `mainCheckout`, not the toplevel; S1 behaviour 7 pins a second worktree silent after the first was told.
- red team: the hook tests post on the real home; S3 passes `deps.home` and its behaviour shows the real `~/.claude/pilot` untouched.
- red team: a plain start's stderr is pinned not to match `/bypassed/` (L5).
- red team: new tests spawn git (`aRepo`), moving the gate's pinned spawn ceiling (`scripts/gate.mjs:40`); each slice reports its delta.

## 7. Out of scope

- The deck's Start button: it has no stderr; the deck tab is unchanged (ADR 0268 A4 of its run).
- Any change to what bypass does, to `bypass.json`, or to deny and ask rules.
- `docs/OPERATING.md`, the README's Features list beyond one bullet, other agents' prompts.
- Re-telling a repository after the marker is written.

## 8. Slices

Width 2; longest stem 2

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | `pilot start` tells a never-told repository about bypass, once | 2, 5, 6 | `scripts/bypass.mjs`, `bin/pilot.mjs`, `scripts/test/bypass-hint.test.mjs` (new), `deck/test/start-hint.test.mjs` (new) | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S1](slices/S1.md) |
| S2 | The install report, README and doctor name bypass | 1, 3, 7 | `README.md`, `docs/INSTALL.md`, `deck/doctor-bypass.mjs`, `deck/doctor.mjs`, `deck/test/doctor-bypass.test.mjs`, `scripts/test/bypass-docs.test.mjs` (new), `docs/adr/0272-bypass-discoverable.md` (new), `docs/adr/README.md` | – | `pilot:typescript-reviewer` | [S2](slices/S2.md) |
| S3 | An auto-mode `Blocked:` item tells the repository once; the pilot may too | 4 | `hooks/lib/blocked.js`, `hooks/test/blocked-hint.test.js` (new), `agents/pilot.md` | S1 (`bypassHint`, `recordHint`, `pilot bypass hint`) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S3](slices/S3.md) |

No slice touches `scripts/sync.mjs` or `scripts/land.mjs` (land-again-kept S2).

## 9. Acceptance evidence

1. The install's step-10 report, read in a throwaway install, names `pilot bypass on` and its cost; `pilot start` is the start command it gives.
2. The README's Install section names it.
3. `pilot start` in a throwaway repo: one hint line on stderr with the repo's auto-mode count; a second start: none.
4. `pilot doctor` there: the row's step reads `off` and `pilot bypass on`; after `pilot bypass on` in a terminal, `on` and `pilot bypass off`.
5. A crew call auto mode denies in the throwaway repo: its `Blocked:` item carries the line; the next one does not.
6. `pilot bypass on` run from Claude Code's Bash still exits 2.

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 2, 5, 6 |
| S2 | planned | – | – | – | – | 1, 3, 7 |
| S3 | planned | – | – | – | S1 | 4 |
| bypass-discoverable | planned | feat/bypass-discoverable | – | – | S1, S2, S3 | 1-7 |
