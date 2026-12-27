# installed-commit: show the installed commit beside the version

Ticket `itm_5bc54517c252` · base `hazzardrust-pilot` (4a3ca3a8) · ADR `docs/adr/0296-installed-commit.md`

## Overview

- **What changes**: `pilot status` and the deck's health answer name the exact commit beside the version. `pilot doctor` shows it too. `pilot update` says when newer code waits behind the same version number.
- **Why**: Two installs can carry the same version number and different code. Today both read 0.9.20, so nobody can tell which code is running.
- **What you'll notice**: The version line in `pilot status` gains a short commit for the running deck and one for the installed plugin. When they differ, the deck is still running older code. When newer code waits at the same version, `pilot update` prints the two commands that fetch it.
- **Can it be undone**: Two-way door. Nothing is stored, and a revert removes the extra text. It touches the terminal output and one added field in the health answer.

## 1. Problem

The version comes only from `package.json`, so new code under an old number looks like no change. 0.9.20 covers 365
changed files between its bump (ecad335e) and f9829eef. The user cannot tell which of those is installed, nor whether
the running deck, which outlives an install, has picked it up. `pilot update` compares versions only, so it says "is up to
date" while newer code waits.

## 2. Spec

All lines are *assumed*: the user chose no grilling (L1). The pilot accepted 1 to 4 and added 5.

| # | Behaviour | Evidence and bar |
| --- | --- | --- |
| 1 | `pilot status` shows a commit beside each version: the running deck's and the installed plugin's. | `version  0.9.20 f9829eef (plugin 0.9.20 f9829eef)`, 8 characters each. After a same-version reinstall with the old deck still up, the two differ (before: 0.9.20 both times). |
| 2 | The health answer carries `commit`: the 40-character commit recorded when that deck started, or null. practitioner: release engineer, build info on the health endpoint. | `GET /api/health` on a deck run from an installed copy equals `gitCommitSha` in the install record; it stays the same after the record changes under the running deck. |
| 3 | When the commit cannot be known, status prints `commit unknown`, never a guess and never an error. | 5 cases give null: no record, malformed JSON, no entry for this root, a commit that is not 40 hex, two entries for this root that disagree. A checkout and an older deck print `commit unknown`. |
| 4 | *found* `pilot doctor`'s `deck version` row shows both commits and no longer says "matches". | Same version, two commits: both in the row (before: `0.9.20 matches the plugin's 0.9.20`). |
| 5 | When the marketplace offers the same version at another commit, `pilot update` names both commits and prints how to get the new code. It does not say "is up to date" and reinstalls nothing itself. | One version, two commits: both commits and the 2 commands printed, 0 `claude plugin update` calls (before: `pilot 0.9.20 is up to date`). Same commit: still `is up to date`. |
| 6 | *added* A scratch deck whose port is taken before it starts takes another port, and one that exits says why. | A test holds the first port: it starts on another (before: `it exited with code 1`, CI red at b0da4d7d). |

The ticket's wording "after an update with the same version" cannot happen through `claude plugin update`; see §3. The
evidence is therefore a same-version **reinstall**.

## 3. Findings

- `deck/version.mjs:8-9`: the one read of the version; health, status, doctor and the MCP server import it.
- `deck/health.mjs:40-57` builds the answer. `deck/probe.mjs:36-47` copies named fields only, so `commit` must be added there.
- `deck/status-command.mjs:59` prints the version line. `deck/doctor.mjs:661` says "matches". `doctor.mjs` is 799 lines and the bar
  is 800 (`deck/test/facades.test.mjs:19`), so its edit adds no line.
- An installed copy has no `.git` (`deck/spawn-root.mjs:27`, and `ls -a` of the 0.9.20 cache).
- The commit is in Claude Code's install record. Probe: `grep -A12 '"pilot@' ~/.claude/plugins/installed_plugins.json` gave
  `installPath …\0.9.20`, `gitCommitSha f9829eef…`. The status root equals that `installPath`. `scripts/update.mjs:28` and
  `scripts/plugins.mjs:79` already read this file; `update.mjs` takes the directory from `CLAUDE_CONFIG_DIR`, else `~/.claude`.
- Same-version behaviour, Claude Code 2.1.355, scratch `CLAUDE_CONFIG_DIR` and a two-commit demo plugin: `claude plugin marketplace update`
  then `claude plugin update` said "already at the latest version (0.1.0)", with commit and code unchanged. `claude plugin uninstall`
  then `install` changed both, and reset `installedAt`. This agrees with ADR 0246 A8.
- The 2026-12-15 install fits that finding: it was a 0.9.19 to 0.9.20 update, not a same-version one. `0.9.19/.orphaned_at` holds
  06:10:04.833Z and the record's `lastUpdated` is 06:10:04.818Z; the 0.9.20 directory was created that same minute. `installedAt`
  (2026-11-20) survives an update. The ticket's "0.9.20 before and after" is therefore not what the machine shows; the fault stands
  without it, since later code at 0.9.20 would not be fetched.
- `pilot update` skips the plugin update when versions match (`scripts/update.mjs:83`) and prints "is up to date".
- The offered commit is readable: the marketplace clone holds `.git`, and `git -C <installLocation> rev-parse HEAD` gave f9829eef,
  equal to the record. In the scratch config it equalled the newly pushed commit after `marketplace update`, and the record's after a reinstall.
- What a reinstall changes besides code (scratch config): the plugin's data directory is kept with `--keep-data`. The enabled setting
  is dropped, and a plugin whose marketplace entry says `defaultEnabled: false`, as pilot's does (`.claude-plugin/marketplace.json:12`), comes back off.
- The recorded commit does not reveal hand edits to the installed files (A4).
- No screen shows the version. `deck/ui/js/deck.mjs:28` reads health for the checkout banner; `deck/rune/src/speed.rs:240` for the store size.
- Neighbours: `feat/deck-media` changes `deck/README.md`, which S1 also edits (two table rows); it changes no other file of this run.
  `feat/deck-message-events` changes none.
- **unconfirmed**: that Claude Code keeps the `gitCommitSha` field in later versions. S1 behaviour 2 owns the fallback: `commit unknown`.

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| plugin identity (`deck/version.mjs`) | `PLUGIN_VERSION`, `PLUGIN_COMMIT`, `installedCommit(root, configDir)`, `versionLabel(version, commit)` | finding and reading the install record, matching the root, validating the commit, the shown form | local-substitutable: a temp config directory |
| update (`scripts/update.mjs`) | `update({ run, home, deckLive, configDir, headOf })` gains `offered` in its answer | the marketplace clone's commit, the comparison | true external (`claude`, `git`): both injected |
| deck probe (`deck/probe.mjs`) | `probeDeck(url)` gains `commit` | field validation | in-process |

Deletion test: without `versionLabel`, status and doctor each repeat the short form and the unknown case. No fold slice.
`update.mjs`'s own version reader stays: it throws when the record is missing, and `installedCommit` must not. S2 takes the commit from `installedCommit`.

## 4. Ubiquitous language

- **Install record**: Claude Code's `installed_plugins.json`, one entry per installed plugin and scope.
- **Installed commit**: the `gitCommitSha` the install record holds for a plugin root.
- **Offered commit**: the commit the marketplace clone stands at after it is refreshed.
- **Running commit**: the installed commit as the deck read it when it started.

## 5. Locked decisions

- **L1 No grilling** (user, itm_dda0165e4a4a): no design question is posted; the decisions in §6 stand assumed, for the pilot's verdicts.

## 6. Assumed decisions

- **A1 The commit comes from the install record.** Level: technical. Default: match the entry whose `installPath` is this root and
  read its `gitCommitSha`. Trade: it is Claude Code's own file and may change shape; then the line reads `commit unknown`.
  Rejected: stamping the commit into a tracked file, which cannot name its own commit; reading the marketplace clone, which
  moves ahead of the install.
  Verdict: stands
- **A2 The deck reads its commit once, at start.** Level: technical. Default: a constant beside `PLUGIN_VERSION`. Trade: none seen; a
  read per request would show the new commit while old code runs, which is the fault being fixed.
  Verdict: stands
- **A3 Unknown is said, and a checkout is unknown.** Level: functionality. Default: `commit unknown`. Trade: a deck run from a worktree
  shows no commit. Rejected: asking git, which adds a process start and hides uncommitted edits.
  Verdict: stands
- **A4 Hand edits to an installed copy are not detected.** Level: functionality. Default: out. Trade: the commit names what was installed, not
  that no file changed since. Rejected: hashing the tree on start, a cost on every start for a rare case.
  Verdict: stands
- **A5 `pilot update` prints the reinstall and does not run it.** Level: functionality. Default (the pilot's instruction): it prints
  `claude plugin uninstall pilot@pilot --keep-data`, then `claude plugin install pilot@pilot`, on two lines because PowerShell 5.1 has no
  `&&`. It adds that pilot comes back off, with the `enable` command for a user who had it on, and that a running deck keeps the old
  code until it restarts. Trade: two commands by hand; the text names the user scope only. Rejected: reinstalling itself.
  Verdict: stands
- **A6 Doctor shows both commits, its verdict unchanged.** Level: functionality. Default: a differing commit stays `pass`. Trade: the reader
  compares the two. Rejected: `warn`, since a scratch deck or a checkout differs by design; replacing the deck on a differing commit,
  since commits have no order and two sessions could replace each other's deck.
  Verdict: stands
- **A7 No web or Rune change.** Level: functionality. Default: out. Trade: the commit is seen in the terminal only. Neither screen shows the version today.
  Verdict: stands
- **A8 An offered commit that cannot be read is said.** Level: technical. Default: `pilot 0.9.20 is up to date by version; its commit could
  not be compared`, exit 0. Trade: a longer line on a marketplace that is not a git clone. Rejected: a plain "is up to date".
  Verdict: stands

## 7. Out of scope

`pilot update` reinstalling by itself (A5), hand-edit detection (A4), any web or Rune surface (A7), automatic deck replacement (A6),
and the version bump policy.

## 8. Slices

Width 1; longest stem 2

| Slice | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- |
| S1 The version line names the commit | 1, 2, 3, 4 | `deck/version.mjs`, `deck/health.mjs`, `deck/probe.mjs`, `deck/status-command.mjs`, `deck/doctor.mjs`, `deck/README.md`, `deck/test/installed-commit.test.mjs` (new), `deck/test/status-command.test.mjs`, `deck/test/doctor-deck.test.mjs`, `docs/adr/0296-installed-commit.md` (new) | – | `pilot:typescript-reviewer` | [S1](slices/S1.md) |
| S2 The update says when newer code waits at the same version | 5 | `scripts/update.mjs`, `scripts/test/update.test.mjs` | S1 (`installedCommit`, `versionLabel`) | `pilot:typescript-reviewer` | [S2](slices/S2.md) |
| S3 A scratch deck takes another port when its own is taken (added) | 6 | `deck/scratch.mjs`, `deck/test/scratch-port.test.mjs` (new) | S2 | `pilot:typescript-reviewer` | [S3](slices/S3.md) |

Estimated diff: S1 about 130 lines, S2 about 60, tests included. The ticket said 1 slice; line 5 adds the second. The health field is an API boundary, so security is reviewed once on the feature.

red team: `probeDeck` copies named fields, so a health field alone would never reach status; `deck/probe.mjs` is in the slice.
red team: `doctor.mjs` has one line to spare; its edit is in place.
red team: a drive letter's case can differ between the record and the root on Windows, so an exact string match would read unknown;
S1 compares with `path.relative`.
red team: any local process can answer on the port, and status prints what it says; the probe accepts 40 hex characters only.
red team: `git -C` in a directory with no `.git` answers for a parent repository; S2 checks for `.git` first.
red team: a reinstall at the same version does not replace the running deck (`isOlder` is false), so S2's text says it must restart.

## 9. Acceptance evidence

1. On a scratch config directory holding a copy of the plugin and an install record, a scratch deck starts and `pilot status` shows one commit twice.
2. The record's commit is changed as a same-version reinstall changes it, with the deck left up: status shows two different commits.
3. The deck is restarted: status shows the new commit twice. `GET /api/health` holds it in full.
4. The record is removed: status prints `commit unknown` and exits 0.
5. `pilot doctor` shows both commits in the `deck version` row during step 2.
6. On a scratch config whose marketplace has a newer commit at the same version, `pilot update` names both commits and prints the commands. After they are run, it says `is up to date`.

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 1, 2, 3, 4 |
| S2 | planned | – | – | – | S1 | 5 |
| S3 (added) | planned | – | – | – | S2 | 6 |
| installed-commit | planned | feat/installed-commit | – | – | S1, S2, S3 | 1-6 |
