# landing-fixes: a landing settles its own small faults

Ticket `itm_7c670d46a26d` · base `hazzardrust-pilot` (f1eaf935) · ADR NNNN · merged tickets: none (itm_b837cdca2273)

## Overview

- **What changes**: A signed-off feature lands without help in four cases that used to stop it. These are a taken decision-record number, a process limit passed by a little, a missing package install, and an answer nobody was woken for.
- **Why**: On 24 December one signed feature took about six hours to land. Every feature behind it waited.
- **What you'll notice**: Fewer landings stop and ask. When a landing raises the process limit, the closing report says so in one line. A failed install names its reason.
- **Can it be undone**: Two-way door. A revert brings the old behaviour back. It affects every landing in every repository that uses pilot.

## 1. Problem

After the user signs a feature off, its landing can stall for hours on faults pilot could settle itself, and every feature behind it waits. "Nothing blocks the deck" was signed at 23:49Z and landed at 05:43Z (itm_698635d200b8).

## 2. Spec

All nine lines are the ticket's, accepted by the pilot with the sharpenings shown.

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

### 2.1 Edge cases

| # | Spec | Category | Case | Where it shows | What it says | What they can do next | Slice | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E1 | 1 | more than one at once | The pilot branch moves during the tests | the landing's line on its gate2 | `(<pilot branch> moved; merged again once)` | nothing: tests and number are redone on the new tip; a second move is refused with `run pilot land again` | S1 | test |
| E2 | 1 | interrupted mid-action | The landing is killed at 30 minutes, during the tests | the gate2 | `NOT landed: timed out after 30 min` | `Land again`: the kept folder holds no number | S1 | test |
| E3 | 10 | failure halfway | The edits make a duplicate number or a stale index | the gate2 | `NOT landed: pilot's own edits broke a check: <problem>` | the lander sends it up | S1 | test |
| E4 | 3 | more than one at once | Both caps are exceeded | the closing report | one `cap raised:` line per cap | nothing | S2 | test |
| E5 | 4 | at and past a limit | 101 over | the gate2 | `spawns 15254 is 101 over its cap 15153; a landing raises a cap by at most 100` | the pilot finds the growth or raises by hand | S2 | test |
| E6 | 3 | unsupported input | A repository with no `SPAWN_CEILING` line | the gate2 | the red line as today | as today | S2 | test |
| E7 | 5 | repeated | A gate run inside a test prints the same words | nothing: only the last gate's lines count | – raises nothing | as today | S2 | test |
| E8 | 7 | repeated | The lander waits again after being told of a reply | nothing: told once | – the wait runs on | nothing | S3 | test |
| E9 | 7 | old data or an older version | A lander record stored before this change | nothing: a missing stamp reads as the lander's start | – | nothing | S3 | test |
| E10 | 8 | empty | A repository with no `package.json` | the lander's gate | no install, tests run as today | nothing | S4 | test |
| E11 | 9 | failure halfway | The install fails in the lander's gate | the gate2, by the lander | `Needs attention: <gate2> install, …` with the reason | the pilot fixes the lock file or the network | S4 | test |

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
- Lines (800 is the limit): items 799, store-items 798, integrate 792, server-tools 787 (none touched); land 580, gate 662, lander 499, closing-report 334.
- Overlaps: self-right (builds first) edits `scripts/sync.mjs` on the red-run throw and raises both caps to 15115 / 13473 on its branch; `deck/lander.mjs` in another function. private-run-files S4 edits `scripts/land.mjs`. deck-in-memory S4 edits `scripts/gate.mjs`'s home-store guard.
- **unconfirmed**: how long adding a second worktree takes in this repository (S1 measures it); whether npm's reason is always the first non-empty line after `npm error code` (S4 behaviour 3).

**Seams**

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Own edits | `ownEdits({ cwd, sha, edits })` in `scripts/own-edits.mjs` | a clean worktree at the tested commit, the edits, the quick checks, its removal; replaces the two resets in `mergeIntoPilot` | local-substitutable (git on a scratch repository) |
| Cap raise | `capRaise(output, gateText, spent)` in `scripts/raise-caps.mjs` | reading the gate's verdict, the 100 limit, the new caps and the dated line | in-process, pure |
| Lander wait | `landerWait` page's `replied` | who spoke, told once | local-substitutable (temp deck) |
| Install | `installPackages(cwd)` | the command and the reason it failed | true external (npm), a stub command in tests |

## 4. Ubiquitous language

- **Tested commit**: the merge the suite ran on, read before the install and the tests.
- **Own edits**: the changes pilot itself makes after green: the record's rename, its citations, the index, the cap lines.
- **Process cap**: `SPAWN_CEILING` or `GIT_CEILING`, the most processes a full suite may start.
- **Over**: the measured count minus the cap it exceeds.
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

## 6. Assumed decisions

- **A1** Level: functionality. The 100 counts how far the measured count is over the cap, summed per cap over the landing's merges. Tradeoff: the cap itself can move by 121. Rejected: counting the cap's own move (79 over at most). Question itm_3db1fa8aa000.
- **A2** Level: functionality. No new full run after a cap raise. Cost: the commit that lands differs from the tested one by the cap and its dated line; landings already waiting run in full once, as after a hand-made raise. Rejected: a second run, 16 to 19 minutes each, two of which pass the 30 minute limit. Question itm_fd00bbe7c663.
- **A3** Level: technical. The gate itself says the caps were the only red cause (`gate: red only on the process caps`), printed last. Rejected: the landing working it out from the log, which would drift as red causes are added.
- **A4** Level: technical. A told reply is a `heardAt` stamp on the lander's record, like `toldAt`. Rejected: giving pilot replies a `seq`, which every other wait reads.
- **A5** Level: technical. The lander's gate installs every time, as the landing does. Tradeoff: a few seconds on a repeat gate. Rejected: only when packages are missing, which misses a lock file the merge changed.
- **A6** Level: technical. In the lander's gate, the command prints the install's reason and the lander posts it as `Needs attention:`; in a landing, the deck posts it. Rejected: a deck write from `pilot lander`, which only reads the deck.
- **A7** red team: a gate run inside a test prints the same verdict line. Only a verdict after the output's last `spawns` line counts (E7).
- **A8** red team: the closing report reads the last landing's line only, so a raise pushed with main's merge before a refusal would be lost. It reads every deck line on the gate2 instead.
- **A9** red team: `sync` alone (at a ticket's take) shares `mergeIntoPilot`, so it raises a cap too, within the same 100. Kept: it is the same fault on the same branch.

## 7. Out of scope

- The 30 minute limit on a landing (the pilot decides whether to ask).
- Raising a cap in `pilot integrate`, `pilot test` or CI.
- Moving the caps out of `scripts/gate.mjs`; choosing the install command (itm_f857ec96164d).
- A main-cut feature whose number was already pushed to origin: no new run is one.

## 8. Slices

Width 3; longest stem 2

| Slice | Delivers | Files owned | After | Reviewers |
| --- | --- | --- | --- | --- |
| [S1](slices/S1.md) a retried landing takes a free number | 1, 2, 10 | `scripts/own-edits.mjs`, `scripts/sync.mjs`, `scripts/adr-allocate.mjs`, `scripts/land-adr.mjs`, tests, the ADR | – | typescript |
| [S2](slices/S2.md) a landing raises its own process cap | 3, 4, 5, 6 | `scripts/raise-caps.mjs`, `scripts/gate.mjs`, `scripts/sync.mjs`, `scripts/land.mjs`, `deck/closing-report.mjs`, test | S1 (`scripts/sync.mjs`, `ownEdits`) | typescript |
| [S3](slices/S3.md) a reply wakes the waiting lander | 7 | `deck/lander.mjs`, `deck/store-landers.mjs`, `deck/client.mjs`, test | – | typescript |
| [S4](slices/S4.md) the lander's gate installs packages first | 8, 9 | `scripts/install-packages.mjs`, `scripts/lander.mjs`, `agents/pilot-lander.md`, test | – | typescript |

S1 is the walking skeleton: a whole landing through the new edit step.

## 9. Acceptance evidence

On a scratch deck and a throwaway repository, in this order:

1. Two features with a placeholder record; the first stops in its tests, the second lands, the first lands on retry with the next number.
2. A landing 1 over the cap lands; the closing report shows `cap raised:`, and `scripts/gate.mjs` holds the dated line.
3. A landing 101 over is refused, and the pilot gets `Needs attention:`.
4. A lander waiting after `Needs attention:` moves within a second of a pilot reply.
5. A conflict resolved in a kept folder with no packages: the gate installs, then tests. With a broken lock file, the thread names npm's reason.

## 10. Status table

| Slice | State | Branch | PR | Worktree | Blockers | Delivers |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 1, 2, 10 |
| S2 | planned | – | – | – | S1 | 3, 4, 5, 6 |
| S3 | planned | – | – | – | – | 7 |
| S4 | planned | – | – | – | – | 8, 9 |
| landing-fixes | planned | feat/landing-fixes | – | – | S1-S4 | 1-10 |
