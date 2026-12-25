# Notes: probes behind the findings

All read-only on the repository, at f1eaf935, 2026-12-24, on this machine.

- **F1, F2, F5** `git grep -nE 'docs/design|docs.,.*design' origin/hazzardrust-pilot -- deck/*.mjs hooks/*.js scripts/*.mjs agents skills/*/SKILL.md bin`, then each hit read.
- **F3** A scratch script: 8 processes, each saving its own folder 12 times into one new git repository.
  - `git add` + `git commit -- <folder>`: `plain saves 96 commits 29 failed 82 8344 ms`.
  - The same inside a `mkdir` lock: `locked saves 96 commits 96 failed 0 78327 ms`.
  - A `pre-push` hook that exits 1, `git push -q ../bare HEAD:refs/heads/x`: `private plans are never pushed`, exit 1.
- **F4** In this worktree while its HEAD was the base's own commit: `pilot test --since origin/hazzardrust-pilot` printed `tests green: 616 pass, 0 fail; selected 46 of 876 test files`. `pilotLineage` (`scripts/pilot-branch.mjs:284`) returns `copies: 0` with `tip` true when the branch has no commit of its own. `syncFeaturePr` returns `no PR: <head> already on <base>` through `landedOn`. `stateOf` in `scripts/worktrees.mjs` was read, not run.
- **F6** `git log origin/hazzardrust-pilot --since=2026-11-24 --no-merges -p -U0 -- . ':!docs/design' ':!vendor'`, each added line and message line matched for a user folder (3 spellings) and an address, reserved example domains and `noreply` left out. 92,565 code, 13,723 message and 11,458 prose lines. Hits: 3 in test code with the user's own name; the other 47 were placeholder or runner names (`x`, `u`, `me`, `RUNNER`, `you`) in tests, code and messages. In prose and messages that was 3, all placeholders the list must hold. **Corrected by S6:** the same count with the built check is 8, not 3: 6 lines in messages and 2 in test files. One is a clear misfire (`/home/u1`). The path filter also drops commits that touch only `docs/design`, and merges were left out; with both counted there are 26 outside `docs/design` and `vendor`, 24 of them in messages, mostly `Evidence:` and `Reviewed-by:` lines quoting a full path. B7's bar of 3 is not met.
- **F8** `git ls-files docs/design | wc -l` 2192; folders 237; `du -sh` 17M; `git grep -lE 'docs/design|\.\./design' -- docs/adr | wc -l` 207; `git grep -lE '^paths:.*docs/design' -- docs/adr | wc -l` 192; `git grep -nE '\]\([^)]*design/' -- docs/adr` 0 lines. `git grep -nE '\bpaths\b' -- scripts hooks deck bin` for a reader of the header: `scripts/adr-index.mjs:18` (the key must be present) and `scripts/test/pilot-agents.test.mjs:1098` (ADR 0175 lists two agent files). `npm run test:quiet` in a throwaway worktree of f1eaf935 with `docs/design` removed and committed: `tests 6977 · pass 6940 · fail 4`, the four files F8 names.
- **F9** Open tickets of the deck store, their `plan.artefact`.
- **F10** Each file read whole at the place it names the path. All eight are for old-style runs only; none changes and none gets a slice.

| File | What it does with the path | A private run |
|---|---|---|
| `scripts/checks.mjs:112` | lets a landing stand on the checks of the commit before a `run.json`-only commit | makes no such commit |
| `scripts/test-ledger.mjs:16` | leaves `run.json` and `principles.md` out of the tree a test row is keyed by | has neither in the tree |
| `scripts/merge-generated.mjs:21` | settles a conflict in `run.json` | cannot have one |
| `scripts/worktree-remove.mjs:36` | does not count a changed `run.json` as unsaved work | never changes one there |
| `scripts/glossary-stale.mjs:17` | does not count a plan as a use of a term | has no plan there; old folders still need it |
| `scripts/glossary-diff.mjs` | the same list, imported | the same |
| `scripts/vocabulary.mjs:39` | exempts a committed `run.json` | has none |
| `scripts/vocabulary-exempt.txt` | exempts seven old folders and two old files by name | after the clean-up those lines match nothing, which is harmless |

  With no `docs/design` at all, `test-ledger`'s two git calls exit 0 (an empty scratch repository).

Friction: the code names the plan path in three spellings (a string, `path.join` parts, a glob), so one grep misses some.

## Order of work

25 Dec, the user (chat): this ticket is built before Picture first, so S2, S4, S5 and S9 do not wait for it; Picture first's reader takes `planRef`, which is Picture first's work.

## S4 handoff

All six behaviours are built, on 833f9c6c, branch feat/private-run-files-s4. The full suite was on hold throughout (another landing needed a quiet machine): only named files ran, so integration runs it first.

### Seam change, accepted

`mirrorRecord` cannot stay a plain string for a private run: finding the run folder starts git, and the deck's main thread may not (ADR 0298). An old-style run's call stays synchronous, as its tests need.

```
mirrorRecord(record, runRepo): string | Promise<string>   // a private run's is a promise, written off main
recordIn(cwd, head): { slug, kind, dir, record } | null
commitRecords(cwd, trailers?, view?): boolean
publicTrailers(kind, lines): string[]
```

Default, accepted: a record that names no `artefact`, and whose ticket has no signed plan, is still written into the worktree as today, because existing tests pin it. So a small run with no plan still commits `run.json`.

### Done

- B1 test: `the record goes to the run folder` red (ENOENT on `run.json` in the run folder), then green. 72 pass, 0 fail across `deck/test/record*`, `principles-mirror`, `qa-comment`, `sync-calls*` and `run-record-legacy`.
- `scripts/plan-home.mjs`: new `writeRunFiles({ repo, slug, files })`, whole or not at all. Its half-written file sits in `<deck>/plans/`, which a save and an export both skip. Run by `offMain`, S10's pattern. It does not touch S10's `planDir` lines.
- `deck/server-tools.mjs` (768 lines): `mirrorRecord` exported. A run is private when `record.artefact`, or else its ticket's signed plan, starts `plans/`. Private writes queue one behind another, so the newest record stands; they happen with or without a worktree. A failed write is said in the answer and in deck.log.
- `scripts/test/private-run.test.mjs`: the fixture `repositories(t)` gives `{ origin, work, tip, folder }`: a bare origin, a clone on `feat/demo` equal to its base, `slice/demo-s1`, and `pilot.plans` already in the config.

### B2 to B6, built to this design

**`plan-home.mjs`, two read-only helpers.** Both answer at once with no git when `<storeDir>/plans` does not exist, which keeps the old tests at 0 extra processes.

- `storedRun(repo, slug)`: the run's folder if it holds `run.json`, else null. It uses `storedKey` only, and must never make a key.
- `storedRecords(repo)`: every `run.json` in the repository's run store.

**B2, `recordIn`.** Move it from `integrate.mjs` to `scripts/worktrees.mjs`, beside `runRecord`; `integrate.mjs` already imports `worktrees.mjs`.

- It answers `{ slug, kind: 'repo'|'store', dir, record }`. The worktree's `docs/design/<slug>/run.json` comes first, then `storedRun`.
- In `integrate`, call it once before any merge and hand the result to `subjectOf`, `sliceFileOf` (reads `<dir>/slices/S<n>.md`) and `recordedOf`. `baseOf` keeps its own call. This also frees lines (792 of 800).
- `land.mjs` `recordBase` becomes `recordIn(cwd, head)?.record.base`.

**B3, `publicTrailers(kind, lines)`.** For `store`, keep only `Reviewed-by:` and `Fixes:`; otherwise all lines. Use it only where a commit is written: the base merge's second `-m` and the slice commit. `assertEvidence`, `fixClaim`, `proveAtTip` and `proveOnMerge` keep the full lines. Hand-given `--trailer` lines are filtered too, so a `Co-Authored-By` passed that way is dropped, as the signed interface says.

**B4, `commitRecords`.** If a run store exists and `recordIn` for HEAD says `store`: `savePlan({ repo: cwd, slug, artefact: 'plans/<slug>/architecture.md', message: 'run record' })` and return false. Check that before `ls-files`, but only when a run store exists; a detached HEAD counts as old-style. In `handoff.mjs` `landRecord`, a record with a private artefact calls `savePlan` directly, since HEAD may be a design branch; it still pushes the branch, and its line must not say "record pushed".

**B5, `worktrees.mjs`.**

- A private record is unfinished when `finished` is undefined or `'planned'`: `planned` is only Gate 1.
- `stateOf`: a tree on `feat/<slug>` that would be `merged-clean` is `open` while its private record is unfinished.
- `landedRun` must also answer false then. Otherwise `prune --run` goes into its landed mode and force-removes unmoved slice trees. That is the dangerous half.
- Changed while building: unfinished is not enough. The lander prunes a landed run before its record is finished (`agents/pilot-lander.md` step 5), so a real landing would have left its trees behind. `underWay` also asks git for the landing merge on the base (`landingsOf`, moved to `pilot-branch.mjs`).
- Old-style runs stay as they are.

**B6 (run).** A whole slice and landing in a throwaway repository against a scratch bare remote, a scratch deck and a temporary `PILOT_DECK_DIR`, with this worktree's pilot; never `pilot land` or `pilot integrate` on a real repository, never the live deck. Count paths under `docs/design` over every commit of every pushed branch, not only the tips. Importing `deck/testUtils.mjs` clears `PILOT_DECK_DIR`, so set it after that import.

### Statistics

- `review-stats`: a commit `feat(<slug>): S<n> …` with no `Review:` line takes those lines from `storedRun`'s `trailers[S<n>].lines`.
- `audit-spend` `recordsAtHead`: add `storedRecords`, newest per slug, since a moved run can be in both places.
- `analytics`: the `docs/design` record if it is there, else the stored one. Outside a repository `storedKey` throws (git exit 128): keep today's "No slice table" line.

### Traps for a later slice

- `node scripts/gate.mjs <file>` runs one file as the suite does. A bare `node --test` fails the spawn pins falsely, even with `PILOT_BRANCH=pilot`.
- `commitRecords`, `recordIn` and `reviewStats` now look for the run store, so a test that calls them needs `lib/fake-home.mjs` or `tempDeck`, or it is refused the real deck store.

### For S6 and S9

- S9: the crew must send `artefact: plans/<slug>/architecture.md` with the first `deck_status` naming a worktree, or the record goes into the worktree (the default above).
- S9: these texts still name `docs/design/<slug>/run.json`: `deck/tools.mjs:273`, `hooks/context-size-guard.js:394`, `skills/pilot-concluding` (`humanSteps`), `skills/pilot-context-full`, `skills/pilot-slices`, `agents/pilot-qa.md:105`, `skills/audit/areas/rederived.md:25`.
- S9: commits that agents write by hand on the branch, such as QA fixes, are not filtered by `publicTrailers`.
- S6: its check belongs before `pushHead` in `integrate` and `pushFeature` in `land`.

## S6 handoff

**Done and pushed.** Part 1; the three calls (`assertPushClean` in `scripts/personal.mjs`) in `integrate` before the merge, its `--trial` before the push, `land` before the main step, `handoff` before the record commit; `scripts/test/personal-push.test.mjs`.

**Seen before the hold.** `personal-push` red 4 of 5, then green 5 of 5. `pilot integrate` in a throwaway repository: exit 1, `a.md:2 user folder`, remote unchanged. The named run then showed 3 reds.

**Changed after that, not run.** Fewer git reads in `scanRange` and `assertPushClean` (one `log` for every tip, one `config`, one `for-each-ref`; `rev-list` only when a message has a hit). The two answers below are unproven:

| Red | Cause | Answer |
|---|---|---|
| `sync-calls`: only listed calls | The daemon's graph holds the push guard's two new process starts | Both listed in `IMPORTED_ONLY` |
| `integrate-pin`: at most 18 git | The check adds reads | Fewer reads, and the bar raised to 22 by count, not measured |
| `sync-calls-driven` | Took 65 s against a 60 s limit; cause not known | None yet: run it alone |

**Review fixes, 8164c66a..HEAD, not run.** Test runs were on hold, so every test here is written and claimed neither red nor green.

| Finding | Fix | Red shown at 8164c66a by |
|---|---|---|
| 1 a message hides the push after it | `$(…)` in double quotes, and in a bare heredoc's body, is read as commands; an open quote in a call that names a push is refused | `push-personal`: `what a message holds…`, `a push inside a quoted substitution…`, `a quote that does not close…` |
| 2, 3 a folder exempts itself; "old" is any remote's | 3 asks the destination remote; 2 asks for a marker any remote holds now, so a second remote's first push passes. 2 is the co-pilot's change to an assumed rule, not a confirmed bug: its validator refuted it, since rule 1 said "in the pushed tree" | `personal`: `an old-style run's own folder…`, `a message the destination already holds…`. `a marker since removed…` was red there too |
| 4 a hand-made resolution | One call in `mergeIntoPilot` before the install and the tests | `personal-push`: `sync refuses what the lander wrote…` |
| 5 an unattended fix | One call in `settle` | `self-right-land`: `a fix that holds personal text…` |
| 6 file names | Read where they are new to every parent, and masked | `personal`: `a new file's name…` |
| 7 the check can be edited | `personal` is in `JUDGES` | `self-right-bar`: `what judges or lands a fix imports nothing…`, unchanged |
| 8 UTF-16, `-diff` | Their new lines are read from the blob | `personal`: `text git calls binary…` |
| 9 a lane allows a text | The refusal says it is the user's to run, and the guard denies `git config pilot.allow-text` | `push-personal`: `a lane may not allow…` |
| 10 the merge's subject | Read with the trailers | `personal-push`: `integrate refuses a slice whose name…` |
| 11 push forms | `:`, `+:`, `--follow-tags`, `GIT_DIR=`, `env -C` and a failed remote lookup are refused | `push-personal`: `a push whose folder, branch or remote…` |
| 12 git calls | `integrate` reads every branch once, through its view | none: 21 is a count until run 4 measures it |

**How each red is shown.** `pilot worktrees add --run private-run-files --detach <scratch> 8164c66a`, `npm ci`, then `git checkout feat/private-run-files-s6 -- <the five test files>` there, and runs 1 to 3 and 6a below: the named tests fail, the others pass. Then `pilot worktrees remove <scratch>`.

**Queued runs**, all from the S6 worktree:

1. `node scripts/gate.mjs scripts/test/personal.test.mjs`: B1 to B5, rules 1 and 2, names, UTF-16. It failed once as a whole file under the gate, reason not read; it passed under `node --test`.
2. `node scripts/gate.mjs scripts/test/personal-push.test.mjs`: each command pushes nothing when refused. It also failed once as a whole file, then passed unchanged.
3. `node scripts/gate.mjs hooks/test/push-personal.test.js hooks/test/shell-write-guard.test.js`: B6, the `git push` half, and the guard's other two denials on the new tokenizer.
4. `node scripts/gate.mjs scripts/test/integrate-pin.test.mjs scripts/test/sync-pin.test.mjs scripts/test/land-pin.test.mjs deck/test/sync-calls.test.mjs`: read the three git counts. Set `integrate-pin`'s limit to its number, never above 21. `sync-pin` (14) and `land-pin` (28) keep their limits, and may go red by the two calls finding 4 adds a merge: send the numbers to the co-pilot.
5. `node scripts/gate.mjs deck/test/sync-calls-driven.test.mjs`: alone, whether its 65 s against 60 s is load or ours.
6. a. `node scripts/gate.mjs scripts/test/self-right-land.test.mjs scripts/test/self-right-bar.test.mjs`. b. `node scripts/gate.mjs scripts/test/integrate*.test.mjs scripts/test/land*.test.mjs scripts/test/handoff*.test.mjs scripts/test/sync*.test.mjs scripts/test/self-right*.test.mjs scripts/test/git-view*.test.mjs`: the neighbours.
7. `node scripts/gate.mjs scripts/test/line-bar.test.mjs scripts/test/host-bar.test.mjs deck/test/host-contract.test.mjs scripts/test/release.test.mjs scripts/test/feature-pr*.test.mjs scripts/test/private-run*.test.mjs`: the host adapter and the bars.
8. B6's `pilot integrate` run again in a throwaway repository with a scratch bare remote and a temporary `PILOT_DECK_DIR`, on the final code.
9. B7: `node scripts/personal.mjs <the base's last commit before 2026-11-24> origin/hazzardrust-pilot`. Before these fixes it listed 4 (2 in test files, 2 under `docs/design`), so B7 is not met; names and UTF-16 can add to it.
10. The phase gate, `pilot test --as implementer --scope slice --since origin/feat/private-run-files`.

**Known gaps.**

- The bytes of a real binary, an image or an archive included; UTF-16 with no byte order mark that does not start with four plain characters; the text of annotated tags; a branch's name.
- A push behind `nice`, `stdbuf`, `env` by its full path, `env -S`, `env -iC`, `bash --rcfile`, `cmd //c` or `git --config-env`; `sudo -D` keeps the old folder; a shortened long option (`--rep=x`, `--al`) is not known.
- An old-style run's folder is exempt for a push to a URL too, and by any remote's branch as last fetched.
- A push behind `xargs`, `eval`, backticks, `bash <<EOF` or a script; sessions that are not pilot lanes; PowerShell, until integrate.
- `land-adr.mjs` and `plan-move.mjs` push unchecked, by decision.
- A message already pushed to the destination is not caught later.
- With `pilot.remote` naming a second remote: `integrate` and `--trial` count what that remote's pilot branch holds as already sent, though they push to origin; `land` reads messages against that remote, though it also pushes to origin.

## S9 handoff

The slice's own diff starts after a07eebec, the merge of S6's df3faa9e; before it, S5 (973d978c) and S10 (cb60473c) were merged. Test runs were on hold: every test here is written and claimed neither red nor green.

| Behaviour | State |
|---|---|
| B1 test | Written: `scripts/test/no-committed-plans.test.mjs`. A `git grep` with the same patterns finds the 22 listed files and no other; `glossary-diff.mjs`, the 23rd, names the folder in a comment only |
| B2, B3 run | Queued, runs 5 and 6 |
| B4 read | The reviewer's |

**Decided here.**

- Agent text says "run folder" and "old-style run", the glossary's words, and gets the folder from `pilot plan dir <slug>`. Saying "save" is enough for an old-style run: `pilot plan save` refuses it and says to commit.
- QA's `Review:` rows: on a new run no commit carries them, so QA returns them with `fixed <sha7>` and the co-pilot adds them to the last slice's recorded `trailers`, where `review-stats` reads them. A slice holds at most 24 lines.
- QA's size limit (5620.5) may not be raised, so three asides in `agents/pilot-qa.md` were cut to make room.
- Two tests that held the old path in agent text now ask for the file name only: `ui-design` and `three-lanes-architect-wording`.

**Queued runs**, from the S9 worktree, after `npm ci`:

1. Red: `pilot worktrees add --run private-run-files --detach <scratch> a07eebec`, `npm ci` there, `git checkout feat/private-run-files-s9 -- scripts/test/no-committed-plans.test.mjs`, then `node scripts/gate.mjs scripts/test/no-committed-plans.test.mjs`: the first test fails and names the agent and skill files; the other two pass. Then `pilot worktrees remove <scratch>`.
2. Green: `node scripts/gate.mjs scripts/test/no-committed-plans.test.mjs`.
3. `node scripts/check-references.mjs`.
4. `node scripts/gate.mjs scripts/test/ui-design.test.mjs scripts/test/three-lanes-architect-wording.test.mjs scripts/test/pilot-agents.test.mjs scripts/test/pilot-rules.test.mjs scripts/test/seam-change.test.mjs scripts/test/slice-interface.test.mjs scripts/test/review-step.test.mjs scripts/test/stuck-prose.test.mjs scripts/test/qa-preview.test.mjs scripts/test/walkthrough-media.test.mjs scripts/test/measure-prompt.test.mjs scripts/test/start-text.test.mjs hooks/test/context-size.test.js`: the neighbours that read the changed text.
5. B2, in a throwaway repository with a temporary `PILOT_DECK_DIR` and this worktree's `bin/pilot.mjs`: `plan dir demo`, write `architecture.md`, `brief.md` and `slices/S1.md` there, `plan save demo`; then an implementer, a reviewer and QA, each an agent in its own worktree, run `plan dir demo` and quote the plan's first line. One agent also writes its file with the Write tool in the real folder's kind of place, under `.claude`, to see whether Claude Code asks for permission there.
6. B3, the same with `docs/design/old/architecture.md` committed on `feat/old`: `plan dir old` prints that folder in each worktree, and `plan save old` refuses and says to commit.
7. The phase gate: `pilot test --as implementer --scope slice --since origin/feat/private-run-files`.
