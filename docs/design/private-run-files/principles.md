# Principles review of private-run-files at 14a3a28c9b110a2f08a6af8d4474b7379f457a17

Principles review of private-run-files at 14a3a28c9b110a2f08a6af8d4474b7379f457a17: 7 findings, 6 nits, none blocks QA. Findings 1 to 6 net about -34 product lines. Finding 7 is over the small-diff limit. Diff coverage and diff mutation were NOT measured, so nothing here vouches for how strong the assertions are.

**1. The case against**

Net lines are estimates for product code.

| id | case it is not needed | with less | verdict | evidence | net |
|---|---|---|---|---|---|
| L1 | files in the deck store | agents cannot edit plain files | needed | spec 1, 2 | 0 |
| L2 | one layout only | 8 live old runs break | needed | spec 9 | 0 |
| L3 | one version field | code tested and plan signed blur | needed | spec 4 | 0 |
| L4 | bare git | 82 of 96 parallel saves failed (artefact F3) | needed | spec 1, E1, E2 | 0 |
| L5 | key on the path | clones and moves split the folder | needed | spec 2, E4, E5 | 0 |
| L6 | hook alone | `--no-verify` gets past it | needed | spec 7, E15 | 0 |
| L7 | check at one point only | a change goes unseen until then | needed | spec 4 | 0 |
| L8 | parse the shell to find a push | git tells a pre-push hook the exact refs | simplify | finding 7, `hooks/shell-write-guard.js:392` on | about -110 |
| L9 | copy files only | earlier versions lost | needed | spec 7 | 0 |
| L10 | commit the plan on the design branch | plan paths are pushed | needed | spec 1, 10 | 0 |
| L11 | delete without comparing | a bad copy loses a file | needed | spec 6, E13 | 0 |
| A1 | publish the spec | private remarks leak | needed | spec 11 | 0 |
| A2 | one rule | names in code block pushes, or prose leaks | needed | spec 5 | 0 |
| A3 | say nothing | a change is not seen | needed | spec 4 | 0 |
| A4 | do not count files naming a moved folder | the PR says old paths lead to old commits, with no number | simplify | nit 3, `scripts/plan-move.mjs:172` | -14 |
| A5 | an opt-in setting | second path to maintain | needed | spec 8 | 0 |
| A6 | QA on real repositories | process record | needed | no built line | 0 |
| S1 | `pilot plan` main also owns `move` | no import cycle | simplify | finding 1, `scripts/plan-home.mjs:25` | +3 |
| S2 | sign on `sha` | a private plan cannot be signed | needed | spec 3 | 0 |
| S3 | no check | edits unseen | needed | spec 4 | 0 |
| S4 | leave the record in the worktree | the repository holds it | needed | spec 1, 10 | 0 |
| S5 | the old PR body | publishes the spec | needed | spec 11 | 0 |
| S6 | one git per remote tip | one git for all | simplify | finding 4, `scripts/personal.mjs:218` | +2 |
| S7 | its own git runner and file walk | reuse `plan-home`'s | simplify | finding 5, `deck/store-bundle.mjs` `gitIn`, `holdsFile` | -9 |
| S8 | manual removal | no proof of a byte-equal copy | needed | spec 6 | 0 |
| S9 | leave the agents' text | the crew writes the old way | needed | spec 1, 2 | 0 |
| S10 | the deck finds the folder for a cleared session | the start text names the command that prints it | simplify | finding 3, `deck/record-answer.mjs:29` | -25 |
| S11 | no spec line asks for it | a flaky Rust test stays red | needed | no spec line; `scripts/gate.mjs` dates `retry_reconnects` red | 0 |
| S12 | export silently | a lost store replaces the only good bundle | needed | spec 7 | 0 |

| surface | whole surface | look-for it fails | findings | net |
|---|---|---|---|---|
| `plan-home` exports | run store module, 15 exports; S1's block lists 3 | grew as fast as its callers; part of it forces callers to work around it | 1, 2, 5 | -10 |
| `pilot plan dir/save/move` | the `pilot` CLI | none; exit codes and help match its siblings | 0 | 0 |
| `personalHits`, `scanRange`, `assertPushClean` | the check, 6 pushing callers and the hook | many fine-grained calls for one question | 4 | +2 |
| Bash hook | PreToolUse guard | re-derives what git already knows | 7 | over limit |
| Host verbs | `hostFor` | none; one wrapper, callers unchanged | 0 | 0 |
| `deck_post` / `deck_ticket` `planVersion` | MCP tools | none; refusals name the command to run | 0 | 0 |
| `GET /api/record` | read by the hooks, wait, schedule, `pilot pr` | every caller pays for a field one caller reads | 3 | -25 |
| store export/import | bundle format | reaches round `savePlan` | 5 | in row 1 |
| PR body, QA note, trailers | what others see | none | 0 | 0 |
| internal | | hand-kept list | 6 | 0 |

Strongest argument against: the push check guesses what a shell command will push, in a hand-written Bash parser whose three main functions score 51, 32 and 19 on complexity, and it cannot see PowerShell (§7). I would have had git run the check itself: a pre-push hook set through the session's environment, which then runs the repository's own hook. The feature could do without the deck looking up the plan folder.

**2. Verdict**: 7 findings, 6 nits. Findings 1 to 6 net about -34; nits 1 to 4 about -93 more, 46 of them a test.

**3. Tools**

| check | command | result | runtime |
|---|---|---|---|
| diff coverage | `pilot evidence --dir … --base origin/hazzardrust-pilot` | `Diff coverage: not run (no selection: selection is 79719 characters of argv, over 24000)` | 27 s |
| diff mutation | same run | `Diff mutation: not run (no coverage to choose mutants from)`; no survivors to list | same |
| complexity | eslint `complexity: 10`, 80 files | 115 functions over 10, old code included | 10 s |
| duplication | jscpd | 4 clones, 33 lines, 0.13% | 4 s |
| dead code | knip, whole repository, no config | noisy; new names it lists have in-file or `offMain` string callers | 9 s |
| dependency shape | madge | 7 cycles; `plan-home > plan-move` is this feature's | 7 s |
| slices | `check-slices.mjs` | 3 gaps, all in S12.md | |
| terms | `glossary-diff.mjs` | 0 candidates; all six §4 terms are in `GLOSSARY.md` | |

I ran no test suite, as briefed.

**4. Findings**

| # | surface | severity | principle | where | evidence and consequence | symptom | minimal fix | net |
|---|---|---|---|---|---|---|---|---|
| 1 | plan-home | finding | modularity | `scripts/plan-home.mjs:25`, `scripts/plan-move.mjs:21` | New import cycle (madge). Every reader of a plan also loads the clean-up, the host adapters and what they import: 51 modules against 44, median 94 against 81 ms over 3 loads, paid in each worker the deck starts for a plan. | unknown unknowns | `bin/pilot.mjs` sends `plan move` to a small `main` in `plan-move.mjs`; `plan-home` drops the import. Not a removal: the verb needs an owner. One test calls `main(['move'])`. | +3 |
| 2 | plan-home | finding | subtraction | `scripts/release.mjs:90` `savedArtefact` | Its comment says a repository that never held a private run "is given no key". Run on a scratch repository with a `plans/` folder on the machine: no `pilot.plans` before, `other-bcb9e0c01625` after the `planHome` call it makes. `storedRun` answered null and wrote nothing. So a landing can write to the config of a repository that has no private run. | unknown unknowns | Use `storedRun(repo, slug)`; delete the `exists` check and the `fs` and `storeDir` imports. | -5 |
| 3 | `/api/record` | finding | subtraction, efficiency | `deck/record-answer.mjs:29` `withPlanDir`, `scripts/plan-home.mjs:179` `planDir` | With a yellow plan, each answer starts 1 worker and at least 1 git to add `plan.dir`. Only `hooks/session-handoff.js:355` reads it, and only for a private plan; old-style plans pay for nothing. That hook already has the fallback text "folder `pilot plan dir` prints for its slug". | cognitive load | Delete `withPlanDir`, `planDir`, the route's wrapper and the hook's `dir` branch; always name the command. It narrows S10's Interface and behaviour 1, so S10.md and its tests change too. Smaller: skip it when there is no `planVersion`. | -25 |
| 4 | personal | finding | performance | `scripts/personal.mjs:216-218` `isOldRun` | One `git ls-tree` per remote tip until one matches. This repository has 262 distinct tips. 20 took 1.66 s, so about 22 s for a folder no remote holds (extrapolated). One `cat-file --batch-check` over every ref took 0.24 s. Three such folders pass the hook's 45 s, and the refusal then says the scan stopped instead of naming the line. Only pushes with a hit under `docs/design/` pay it. | unknown unknowns | One `cat-file --batch-check`, as `plan-home.mjs:145` already does. Needs a git call that takes input, so it adds. | +2 |
| 5 | store bundle | finding | modularity | `deck/store-bundle.mjs` `planEntries`, `gitIn`, `holdsFile` | `savePlan` only takes a user repository, so export writes `pilot.plans` into the run store and invents an artefact path to pass as one. `gitIn` and `holdsFile` copy `storeGit` and `hasFiles`, but `gitIn` keeps inherited `GIT_*` variables that `plan-home` strips on purpose. | change amplification | Export the locked half of `savePlan` as a save by store folder, plus `storeGit` and `hasFiles`; delete the config write, the invented path and both copies. | -9 |
| 6 | internal | finding | maintainability | `scripts/self-right-bar.mjs:23` | `JUDGES` is "what judges, tests or lands a fix and what that imports". S6 added `personal`, but `integrate` and `worktrees` now import `plan-home`, which is not listed. An unattended fix may therefore edit the file that decides where a landing's record is read. | unknown unknowns | Add `plan-home` to the list. | 0 |
| 7 | Bash hook | finding, over the limit | minimalism | `hooks/shell-write-guard.js:392-550` and `tokens` | 197 net lines added to the file, plus a 147-line test file, to infer what `git push` sends. Probe: `core.hooksPath` set through `GIT_CONFIG_COUNT` ran my pre-push hook over the repository's own setting and gave it the exact ref and sha. Not probed: chaining the user's own hooks, and where a session would set the variable. | cognitive load | Now: leave it, open a ticket. Then: the environment hook, and delete the push parser. It would also cover PowerShell. | about -110 |

Nits:

| # | where | what | net |
|---|---|---|---|
| 1 | `deck/analytics.mjs:21` `recordFile` | repeats `recordIn`'s "worktree first, then run store" rule | -8 |
| 2 | `scripts/test/no-committed-plans.test.mjs` `JOINED`, `NEAR = 12` | a harmless edit that puts 13 lines between `planRef` and its use fails it; keep the `docs/design` half | -25 |
| 3 | `scripts/plan-move.mjs:172` `namersOf` | spec 6 does not ask for the count; A4 and S8 do, so it is the user's to drop | -14 |
| 4 | `scripts/test/plan-move-tree.test.mjs` | 66 processes a run; proves nothing more once the clean-up PR is merged, so delete it then | -46 |
| 5 | `scripts/plan-move.mjs:69`, `scripts/worktrees.mjs:180` | "finished, and not `planned`" is written in both | 0 |
| 6 | `slices/S12.md`, `slices/S1.md` | S12 lacks its `Rewrite check:` and `Misses:` lines and an `after` reason; S1's Interface lists 3 of 15 exports | docs |

Test depth: no test reaches past an interface. The lock tests stop a save through its message argument, not by building a lock folder.

**5. Friction**
- `pilot evidence` cannot measure a diff this wide: its test selection is 79,719 characters against a 24,000 limit. Batching the selection would fix it.
- `check-slices` passes a missing S11 file without a word.
- One of my shell commands hung for 120 s through my own mistake (a `cat` with no input). It has ended.

**6. Pushback on the brief**
- "The suite already ran" does not cover assertion strength. For `plan-home`, `personal` and `plan-move`, where a miss loses or publishes a file, I would run mutation on those three alone before Gate 2.
- Nothing says when the old layout goes. 23 files are listed as old-run readers for 8 live runs. Without a ticket to remove them, every later change to plans carries both layouts.
- S11 is a test fix with no spec line. It should have been its own small change.

My worktree is removed. I changed no tracked file.
