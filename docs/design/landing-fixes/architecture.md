# landing-fixes: a landing settles its own small faults

Ticket `itm_7c670d46a26d` · base `hazzardrust-pilot` (f1eaf935) · ADR NNNN · merged tickets: none (itm_b837cdca2273)

## Overview

- **What changes**: A signed-off feature lands without help in five cases that used to stop it. These are a taken decision-record number, a process limit passed by a little, a missing package install, an answer nobody was woken for, and two good test runs that together pass 30 minutes.
- **Why**: On 24 December one signed feature took about six hours to land. Every feature behind it waited.
- **What you'll notice**: Fewer landings stop and ask. The closing report says when a landing raised the process limit. A landing that needs two full test runs can now take an hour or more, and a hung one is stopped later. Its thread says which test run it is on, and when it waits for a turn.
- **Can it be undone**: Two-way door. A revert brings the old behaviour back. It affects every landing in every repository that uses pilot.

## 1. Problem

After the user signs a feature off, its landing can stall for hours on faults pilot could settle itself, and every feature behind it waits. "Nothing blocks the deck" was signed at 23:49Z and landed at 05:43Z (itm_698635d200b8).

## 2. Spec

Lines 1 to 9 are the ticket's, accepted by the pilot with the sharpenings shown. Lines 11 and 12 are the ticket's 10 and 11, agreed by the user (itm_08146b48ddec); line 10 is this plan's. Line 13 is *assumed* (L10).

| # | Behaviour | Evidence and bar |
| --- | --- | --- |
| 1 | A retried landing never lands under a decision-record number another feature has taken: it gets the next free one. | Test: A's landing stops during its tests in a kept folder, B lands with 0168, A's retry lands with 0169; 0 duplicate numbers. Red before. |
| 2 | A number that is still free is kept. | Test: the same stop with nothing landed in between; A lands under 0168, the first number it would have had. |
| 3 | A landing with 0 failed tests, red only on a process cap, raises the cap and carries on, with no PR for the user. This covers the merge of main into the pilot branch and the feature's own. | Test on each of the 2 merges: a count over the cap ends landed, the cap at the count + 21 (all processes) or + 18 (git). Red before. |
| 4 | It raises by at most 100 per landing, over both merges together (measured as A1 says); past that it stops and the pilot is told. | Test: 100 over lands, 101 over is refused naming count and cap; 60 on main's merge then 41 on the feature's is refused. |
| 5 | A failed test, or any other red cause, raises nothing. | Test: 2 causes (1 failed test; a leftover process), each with a count over the cap, leave the cap as it was. |
| 6 | Each raise leaves a dated line in `scripts/gate.mjs` with the count and the likely cause, and 1 line in the closing report. | Test reads both after a raise, and after a raise in a landing that was then refused and retried. |
| 7 | A pilot's reply on a due gate2 wakes a waiting lander at once; so does the user's (*implied*, as for a lander that ended idle). | Test through the client: the wait ends in under 1 s, once per reply; before, it ran to its timeout. |
| 8 | A landing folder gets its packages before any test starts in it, the lander's own gate included. | Test: a kept folder with 0 packages, resolved: install first, then the tests. Red before. |
| 9 | A failed install names its reason, and no test run starts. | Test: 0 test runs, and the reason is npm's own line, not `Command failed`. |
| 10 | practitioner: release engineer, artefact provenance. What lands is the tested commit plus pilot's own edits only. | Test: a suite that commits a file, edits a file and leaves an untracked record; 0 of the 3 reach the pilot branch. |
| 11 | (ticket 10) A landing's 30 minutes start with each test run, not with the landing, and waiting for a turn to test does not count. | Test: 2 runs, each under the limit and together over it, end landed; a wait longer than the limit stops nothing. Red before. |
| 12 | (ticket 11) A test run that passes its own limit is stopped with everything it started, and the landing's thread says which run it was. | Test on Windows and Linux: a hung run of 3 nested processes, 0 left; 1 line naming `main` or the feature's branch. |
| 13 | A landing's thread says when each test run starts and what it tests, and when it waits for a turn. | Test: 1 line per run within 5 s of its start, 2 more only for a run that waits; 0 sessions woken; each line once across a deck restart. |
| 14 | Added after Gate 1 by the user (itm_0c176f93cbaa). A landing whose only new commit changes nothing but the run's own record (`docs/design/<slug>/run.json`) uses the checks GitHub already finished on the commit before it, and waits for no repeat. Any other changed file, or a check that was not green, is waited on as today. | Test: a record-only commit on a green parent lands with no wait; the same commit with one more file, or on a red or unfinished parent, waits or is refused as before. Red before. |
| 15 | Added while building. On Windows a landing goes on when its deck ends, as it does elsewhere (E13), and the next deck gives it its own result. | Test with a real deck process that ends: the landing still runs, is adopted and settles with land's own line. Red before. By a run on Windows: 0 new windows; 0 processes left after a stop. |
| 16 | Added while building. A landing that commits its run record reads that commit for personal text before it pushes the feature. On a find it pushes nothing of the feature and names the commit; main's merge may be on the pilot branch by then, and its own line says so. | Test: a commit hook writes personal text into the record commit; the landing is refused, and the commit is on no branch of the remote. Red before. |
| 17 | Added while building. A deck asked to exit while it is still starting exits, by the same shutdown as later; so does one sent a signal then. | Test: an exit request and a signal, each while the start waits: exit code 0, nothing answers the port, the store closed. Red before. |
| 18 | Added by the user (itm_0bfcf27836de, 26 December). Tests run only when something they check has changed since the last green run. The run's own record is not such a change; a landing reuses a green run of the same code, from here or GitHub; and one place decides for every step and says why. | Test: a landing whose code is already proved in full starts 0 local runs; one more changed file, or a moved pilot branch, runs them. Red before. |
| 19 | Added by the user (itm_70fd73309b49, 26 December), built on `feat/merge-rules`. A merge of a part runs the tests near the change, goes ahead over a red GitHub check when it is green here, and a passed process count only warns. This overtakes lines 3 to 6: with no cap that stops a run, nothing raises one. | Test: `select-merge`, `integrate-checks` and `gate-spawns`; a landing stays as strict as before. |

### 2.1 Edge cases

| # | Spec | Category | Case | Where it shows | What it says | What they can do next | Slice | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E1 | 1 | more than one at once | The pilot branch moves during the tests | the landing's line on its gate2 | `(<pilot branch> moved; merged again once)` | nothing: tests and number are redone on the new tip; a second move is refused with `run pilot land again` | S1 | test |
| E2 | 1 | interrupted mid-action | The landing is killed during the tests | the gate2 | the line of what stopped it | `Land again`: the kept folder holds no number | S1 | test |
| E3 | 10 | failure halfway | The edits make a duplicate number or a stale index | the gate2 | `NOT landed: pilot's own edits broke a check: <problem>` | the lander sends it up | S1 | test |
| E4 | 3 | more than one at once | Both caps are exceeded | the closing report | one `cap raised:` line per cap | nothing | S2 | test |
| E5 | 4 | at and past a limit | 101 over | the gate2 | `spawns 15254 is 101 over its cap 15153; a landing raises a cap by at most 100` | the pilot finds the growth or raises by hand | S2 | test |
| E6 | 3 | unsupported input | A repository with no `SPAWN_CEILING` line | the gate2 | the red line as today | as today | S2 | test |
| E7 | 5 | repeated | A gate run inside a test prints the same words | nothing: only the last gate's lines count | – raises nothing | as today | S2 | test |
| E8 | 7 | repeated | The lander waits again after being told of a reply | nothing: told once | – the wait runs on | nothing | S3 | test |
| E9 | 7 | old data or an older version | A lander record stored before this change | nothing: a missing stamp reads as the lander's start | – | nothing | S3 | test |
| E10 | 8 | empty | A repository with no `package.json` | the lander's gate | no install, tests run as today | nothing | S4 | test |
| E11 | 9 | failure halfway | The install fails in the lander's gate | the gate2, by the lander | `Needs attention: <gate2> install, …` with the reason | the pilot fixes the lock file or the network | S4 | test |
| E12 | 11 | more than one at once | Both test slots are taken for longer than the limit | nothing new on the thread | – the clock starts when the slot is taken | nothing | S5 | test |
| E13 | 11 | interrupted mid-action | The deck restarts during a test run | nothing: the landing goes on | – the run keeps its own clock, and the new deck reads the landing's | nothing | S5 | test |
| E14 | 11 | old data or an older version | A landing started by the deck before this change, adopted by the new one | the gate2 | `timed out after 40 min`, as today | `Land again` | S5 | test |
| E15 | 11 | failure halfway | An install, git or a push hangs, with no test running | the gate2 | `NOT landed: stopped after 30 min with no test running` | the lander sends it up | S5 | test |
| E16 | 12 | failure halfway | The hung run cannot be stopped (access denied) | the gate2 | the run's line, with `could not be stopped (<reason>)` | the pilot stops it by hand | S5 | test |
| E17 | 13 | interrupted mid-action | The deck restarts between two test runs | the thread | the later line only, never the first again | nothing | S6 | test |
| E18 | 13 | unsupported input | Another text in the landing's file | nothing | – dropped, only the 4 known steps are posted | nothing | S6 | test |
| E19 | 13 | failure halfway | The landing's file is missing or cannot be read | the thread | – no progress lines; the landing goes on, and the next touch makes the file again | nothing | S5, S6 | test |

None found: 2, 6; categories tried: empty, repeated, interrupted mid-action.

## 3. Findings

- `scripts/sync.mjs` `mergeIntoPilot`: numbers with `allocateAdr` before the tests, then reads `sha`, installs, tests, pushes. A kept folder (`reuse`) therefore keeps the number when tests fail or the deck kills the land; `resume` merges it again and `allocateAdr` finds no placeholder.
- The main-cut path (`scripts/land-adr.mjs` `afterGreen`) already numbers after green, in the tested folder behind a `reset --hard`. That does not remove untracked files, and `allocateAdr` and the index list the folder, so an untracked record would count. No new run is main-cut (ADR 0232); old records still land.
- `scripts/gate.mjs` `runGate`: caps are the last of several red causes (leftovers, home store, Rune tests); nothing printed says which one decided. Gates started by tests print the same `spawns` lines. Probe: `grep -E "^(spawns|left running)" ~/.claude/pilot/logs/20261224T012304553Z-main@58e89d9.log` shows 5 nested `spawns` lines, then `spawns 14922` and `spawns over 14899`.
- That log is main's merge, run by `sync` inside the landing, so spec 3 needs both merges.
- `scripts/gate.mjs` is in `FULL_TRIGGERS` (`scripts/select-tests.mjs:31`): a landing whose proof predates a raise runs in full.
- `deck/lander.mjs` `landerWait` wakes on a user's Sign off only. A pilot's reply carries no `seq` (`deck/store-items.mjs:426`), and the client polls on until `seq`, `settled` or `end` moves (`deck/client.mjs:405`): both ends need the change. `newsSince` already counts pilot and user replies for a lander that ended idle.
- `scripts/lander.mjs` op `gate` starts `pilot test` with no install; `mergeIntoPilot` installs already. `scripts/install-packages.mjs` runs with `stdio: 'ignore'`, so its reason is lost. Probe: a failing `npm ci` prints `npm error code EUSAGE`, then the reason on the third line of stderr.
- `scripts/integrate.mjs` also calls `installPackages`; its own message stands.
- The landing's clock: `deck/landing.mjs` kills the land child 30 minutes after its start (`LANDING_TIMEOUT_MS`), or 40 when a restarted deck adopted it. That covers the slot wait, which has no end, and up to 2 full runs, or 4 when the pilot branch moves. Full runs on 24 December took 18.8 and 15.9 minutes (`notes.md`).
- A selected run that falls back to the full suite takes its slot inside the command (`scripts/integrate.mjs` `runChosen`, `scripts/gate.mjs` `runGate`), so a clock started when the command starts would still count the wait.
- `spawnSync`'s own timeout leaves the tests running. Probe on this computer, a shell starting node 3 deep: with the timeout, 3 of 3 left; with a runner process calling `killTree`, 0 of 3.
- The tree stop exists: `killTree` in `hooks/lib/platform.js`, which the deck's `stopTree` already calls. None is added. Off Windows it gets the process table and no group, so the deck's stop of the landing's group still reaches the run.
- A quiet deck line exists: `EVENT.landingProgress` through `noteDeck`, stored `from: 'pilot', author: 'deck'` with no `seq` (`deck/store-stage.mjs` `deckLine`), as `landing started in …` is today. The lander's wait and `newsSince` read past it, and the closing report reads `landing.line` and, from S2, only `cap raised:` lines.
- A landing holds the computer awake (`deck/awake.mjs`), so only a closed lid can age the clock.
- Lines (800 is the limit): items 799, store-items 798, integrate 792, server-tools 787 (none touched); land 580, gate 662, lander 499, closing-report 334.
- Overlaps: self-right (builds first) edits `scripts/sync.mjs` on the red-run throw and raises both caps to 15115 / 13473 on its branch; `deck/lander.mjs` in another function. private-run-files S4 edits `scripts/land.mjs` and `scripts/integrate.mjs`, where S5 changes one call in `runTests`. deck-in-memory S4 edits `scripts/gate.mjs`'s home-store guard.
- **unconfirmed**: how long adding a second worktree takes in this repository (S1 measures it); whether npm's reason is always the first non-empty line after `npm error code` (S4 behaviour 3).

**Seams**

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Own edits | `ownEdits({ cwd, sha, edits })` in `scripts/own-edits.mjs` | a clean worktree at the tested commit, the edits, the quick checks, its removal; replaces the two resets in `mergeIntoPilot` | local-substitutable (git on a scratch repository) |
| Cap raise | `capRaise(output, gateText, spent)` in `scripts/raise-caps.mjs` | reading the gate's verdict, the 100 limit, the new caps and the dated line | in-process, pure |
| Lander wait | `landerWait` page's `replied` | who spoke, told once | local-substitutable (temp deck) |
| Install | `installPackages(cwd)` | the command and the reason it failed | true external (npm), a stub command in tests |
| Limited run | `limitedRun(command, { cwd, env, fd, limitMs })` in `scripts/limited-run.mjs` | the runner process, the clock, the slot wait, the tree stop | local-substitutable (real processes) |

## 4. Ubiquitous language

- **Tested commit**: the merge the suite ran on, read before the install and the tests.
- **Own edits**: the changes pilot itself makes after green: the record's rename, its citations, the index, the cap lines.
- **Process cap**: `SPAWN_CEILING` or `GIT_CEILING`, the most processes a full suite may start.
- **Over**: the measured count minus the cap it exceeds.
- **Landing clock**: the file `PILOT_CLOCK` names, touched while a landing tests or waits for a turn; a limit counts from its last touch.
- **Kept folder**: the landing worktree a conflict leaves for the lander.

## 5. Locked decisions

- **L1** Grilling level Functionality (the user, itm_6733ee181936).
- **L2** QA on copies only: a scratch deck and a throwaway repository, nothing pushed to GitHub (the user, itm_4e1ab16b7510).
- **L3** The number is given after the tests pass, amending the allocation rule of ADR 0167 (kept by its successor ADR 0200). A kept folder then never holds a number, so lines 1 and 2 follow with no renumbering. Rejected: renumbering a taken number, because `ADR 0291` in a merged file may cite the other feature's record.
- **L4** Own edits are made in a clean worktree at the tested commit, never in the folder the tests ran in (the pilot's condition). Rejected: `reset --hard` in the tested folder, which leaves untracked files that the numbering and the index read.
- **L5** Before the push, the quick checks run on the edited tree and refuse on a problem the tested commit did not have: `checkIndex` (duplicate numbers, stale index, front matter) when the index is generated; `lintGlossary` when `GLOSSARY.md` changed; for a cap, `node --check scripts/gate.mjs` and the two caps read back. The vocabulary check needs no run: the dated line is fixed words, numbers and test file names the suite's own guard just passed; a test pins the fixed words.
- **L6** The number comes from the tested commit's first parent. If the pilot branch moved, the push is refused by git (never forced; `update-ref` compares the old tip in local mode), and the landing fetches, merges, tests and numbers again once, then stops. No stale number can land.
- **L7** This ticket goes before itm_f857ec96164d (the pilot). It calls `installPackages` as it is and adds no command choice.
- **L8** Built after self-right lands: S1 and S2 merge onto its `sync.mjs` throw (which adds `log`) and its caps.
- **L9** Each test run of a landing gets its own 30 minutes, and waiting for a turn is free (the user, itm_08146b48ddec). Amends ADR 0111's 30 minutes for the whole landing. Rejected by the user: one limit for the whole landing.
- **L10** The thread gets a line when each test run of a landing starts, saying what it tests (the pilot, replacing A11; question itm_63ce1904f238, closed on its default with no answer from the user: "A line at each test run"). The user asked on 24 December what a six hour landing was waiting for, and its thread did not say. Cost: 1 to 2 lines a landing, 2 more for each run that waits for a turn, and S6. Rejected: nothing new while it runs.

## 6. Assumed decisions

- **A1** Level: functionality. The 100 counts how far the measured count is over the cap, summed per cap over the landing's merges. Tradeoff: the cap itself can move by 121. Rejected: counting the cap's own move (79 over at most). Question itm_3db1fa8aa000, closed on its default with no answer from the user: "How far the count is over".
  Verdict: stands — assumed: How far the count is over
- **A2** Level: functionality. No new full run after a cap raise. Cost: the commit that lands differs from the tested one by the cap and its dated line; landings already waiting run in full once, as after a hand-made raise. Rejected: a second run, 16 to 19 minutes each. Question itm_fd00bbe7c663, closed on its default with no answer from the user: "No second run".
  Verdict: stands — assumed: No second run
- **A3** Level: technical. The gate itself says the caps were the only red cause (`gate: red only on the process caps`), printed last. Rejected: the landing working it out from the log, which would drift as red causes are added.
  Verdict: stands
- **A4** Level: technical. A told reply is a `heardAt` stamp on the lander's record, like `toldAt`. Rejected: giving pilot replies a `seq`, which every other wait reads.
  Verdict: stands
- **A5** Level: technical. The lander's gate installs every time, as the landing does. Tradeoff: a few seconds on a repeat gate. Rejected: only when packages are missing, which misses a lock file the merge changed.
  Verdict: stands
- **A6** Level: technical. In the lander's gate, the command prints the install's reason and the lander posts it as `Needs attention:`; in a landing, the deck posts it. Rejected: a deck write from `pilot lander`, which only reads the deck.
  Verdict: stands
- **A7** red team: a gate run inside a test prints the same verdict line. Only a verdict after the output's last `spawns` line counts (E7).
  Verdict: stands
- **A8** red team: the closing report reads the last landing's line only, so a raise pushed with main's merge before a refusal would be lost. It reads every deck line on the gate2 instead.
  Verdict: stands
- **A9** red team: `sync` alone (at a ticket's take) shares `mergeIntoPilot`, so it raises a cap too, within the same 100. Kept: it is the same fault on the same branch.
  Verdict: stands
- **A10** Level: functionality. A landing that hangs outside a test run (install, git, push) is stopped after 30 minutes with no test running and no wait for a turn, counted afresh after each run. Tradeoff: a landing that hangs after its tests holds the queue up to 30 minutes past them. Rejected: 10 minutes, which a slow install or network could pass. Question itm_f04c8fc0bb6e, closed on its default with no answer from the user: "After 30 minutes".
  Verdict: stands — assumed: After 30 minutes
- **A11** Level: functionality. Nothing new is said while a long landing runs: the thread keeps its `landing started` line with its time. Tradeoff: an hour of quiet looks the same as a slow landing. Rejected: a line each time a test run starts, 2 to 4 more lines on each thread. Question itm_cb3da0704c1a.
  Verdict: overturned: the user asked what a silent landing was waiting for; L10 replaces it, assumed: A line at each test run
- **A12** Level: technical. A small runner process keeps the clock and stops the tree. Rejected: `spawnSync`'s timeout (3 of 3 processes left); making `runTests` asynchronous, which every caller would have to follow.
  Verdict: stands
- **A13** Level: technical. The clock is one file's time stamp, touched by whoever waits or tests. Rejected: reading the log for the slot line, which nothing prints when the wait ends.
  Verdict: stands
- **A14** red team: a deck restart in mid-landing. The runner is not the deck's, so the run keeps its limit; the new deck counts its 40 minutes from the file's last touch, not the landing's start, which would stop a good second run (E13, E14).
  Verdict: stands
- **A15** Level: technical. A step travels as one line appended to the landing's clock file; the deck reads it while it follows the landing, and posts only the 4 known steps. Tradeoff: a line can be a few seconds late. Rejected: a deck call from `pilot land`, which only the deck may speak for; reading land's output, whose end is the landing's result line.
  Verdict: stands

## 7. Out of scope

- A time limit on `pilot integrate`, `pilot test` or the lander's gate; a shorter test run.
- Raising a cap in `pilot integrate`, `pilot test` or CI.
- Moving the caps out of `scripts/gate.mjs`; choosing the install command (itm_f857ec96164d).
- A main-cut feature whose number was already pushed to origin: no new run is one.

## 8. Slices

Width 4; longest stem 5. S7 was added after Gate 1, S8, S9 and S10 while building, S11 on the user's word before QA.

| Slice | Delivers | Files owned | After | Reviewers |
| --- | --- | --- | --- | --- |
| [S1](slices/S1.md) a retried landing takes a free number | 1, 2, 10 | `scripts/own-edits.mjs`, `scripts/sync.mjs`, `scripts/adr-allocate.mjs`, `scripts/land-adr.mjs`, tests, the ADR | – | typescript |
| [S2](slices/S2.md) a landing raises its own process cap | 3, 4, 5, 6 | `scripts/raise-caps.mjs`, `scripts/gate.mjs`, `scripts/sync.mjs`, `scripts/land.mjs`, `deck/closing-report.mjs`, test | S1 (`scripts/sync.mjs`, `ownEdits`) | typescript |
| [S3](slices/S3.md) a reply wakes the waiting lander | 7 | `deck/lander.mjs`, `deck/store-landers.mjs`, `deck/client.mjs`, test | – | typescript |
| [S4](slices/S4.md) the lander's gate installs packages first | 8, 9 | `scripts/install-packages.mjs`, `scripts/lander.mjs`, `agents/pilot-lander.md`, test | – | typescript |
| [S5](slices/S5.md) each test run has its own 30 minutes | 11, 12 | `scripts/limited-run.mjs`, `scripts/integrate.mjs`, `scripts/sync.mjs`, `scripts/gate-slots.mjs`, `scripts/gate.mjs`, `deck/landing.mjs`, the ADR, 4 tests | S2 (`scripts/sync.mjs`, `scripts/gate.mjs`) | typescript |
| [S6](slices/S6.md) the thread says which test run it is on | 13 | `scripts/limited-run.mjs`, `scripts/gate-slots.mjs`, `scripts/sync.mjs`, `deck/land-child.mjs`, `deck/landing.mjs`, 2 tests | S5 (`PILOT_CLOCK`, `scripts/limited-run.mjs`, `deck/landing.mjs`) | typescript |
| [S7](slices/S7.md) a record-only commit waits for no repeat of the checks (added) | 14 | `scripts/checks.mjs`, `docs/adr/0273-land-again-kept.md`, 2 tests | – | typescript |
| [S8](slices/S8.md) a landing on Windows outlives a restarted deck (added) | 15 | `deck/landing.mjs`, the ADR, 3 tests | S6 (`deck/landing.mjs`) | typescript |
| [S9](slices/S9.md) a landing's record commit is read before its push (added) | 16 | `scripts/land.mjs`, 1 test | S8 | typescript |
| [S10](slices/S10.md) a deck asked to exit while it starts still exits (added) | 17 | `deck/daemon.mjs`, 1 test | – | typescript |
| [S11](slices/S11.md) tests run only when what they check has changed (added) | 18, 19 | `scripts/test-ledger.mjs`, `scripts/checks.mjs`, their callers, `feat/merge-rules` merged in | S1, S2, S3, S4, S5, S6, S7, S8, S9, S10 | typescript |

S1 is the walking skeleton: a whole landing through the new edit step.

## 9. Acceptance evidence

On a scratch deck and a throwaway repository, in this order:

1. Two features with a placeholder record; the first stops in its tests, the second lands, the first lands on retry with the next number.
2. A landing 1 over the cap lands; the closing report shows `cap raised:`, and `scripts/gate.mjs` holds the dated line.
3. A landing 101 over is refused, and the pilot gets `Needs attention:`.
4. A lander waiting after `Needs attention:` moves within a second of a pilot reply.
5. A conflict resolved in a kept folder with no packages: the gate installs, then tests. With a broken lock file, the thread names npm's reason.
6. With the limit set to 1 minute in the copy, a landing of two 40 second runs lands. One whose tests hang is stopped, its thread names the run, and the computer's process list shows none of its processes. The first thread shows 1 line per test run.

## 10. Status table

| Slice | State | Branch | PR | Worktree | Blockers | Delivers |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 1, 2, 10 |
| S2 | planned | – | – | – | S1 | 3, 4, 5, 6 |
| S3 | planned | – | – | – | – | 7 |
| S4 | planned | – | – | – | – | 8, 9 |
| S5 | planned | – | – | – | S2 | 11, 12 |
| S6 | planned | – | – | – | S5 | 13 |
| S7 (added) | planned | – | – | – | – | 14 |
| S8 (added) | planned | – | – | – | S6 | 15 |
| S9 (added) | planned | – | – | – | S8 | 16 |
| S10 (added) | planned | – | – | – | – | 17 |
| S11 (added) | planned | – | – | – | S1-S10 | 18, 19 |
| landing-fixes | planned | feat/landing-fixes | – | – | S1-S11 | 1-19 |
