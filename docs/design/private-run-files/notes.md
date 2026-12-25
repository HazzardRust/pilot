# Notes: probes behind the findings

All read-only on the repository, at f1eaf935, 2026-12-24, on this machine.

- **F1, F2, F5** `git grep -nE 'docs/design|docs.,.*design' origin/hazzardrust-pilot -- deck/*.mjs hooks/*.js scripts/*.mjs agents skills/*/SKILL.md bin`, then each hit read.
- **F3** A scratch script: 8 processes, each saving its own folder 12 times into one new git repository.
  - `git add` + `git commit -- <folder>`: `plain saves 96 commits 29 failed 82 8344 ms`.
  - The same inside a `mkdir` lock: `locked saves 96 commits 96 failed 0 78327 ms`.
  - A `pre-push` hook that exits 1, `git push -q ../bare HEAD:refs/heads/x`: `private plans are never pushed`, exit 1.
- **F4** In this worktree while its HEAD was the base's own commit: `pilot test --since origin/hazzardrust-pilot` printed `tests green: 616 pass, 0 fail; selected 46 of 876 test files`. `pilotLineage` (`scripts/pilot-branch.mjs:284`) returns `copies: 0` with `tip` true when the branch has no commit of its own. `syncFeaturePr` returns `no PR: <head> already on <base>` through `landedOn`. `stateOf` in `scripts/worktrees.mjs` was read, not run.
- **F6** `git log origin/hazzardrust-pilot --since=2026-11-24 --no-merges -p -U0 -- . ':!docs/design' ':!vendor'`, each added line and message line matched for a user folder (3 spellings) and an address, reserved example domains and `noreply` left out. 92,565 code, 13,723 message and 11,458 prose lines. Hits: 3 in test code with the user's own name; the other 47 were placeholder or runner names (`x`, `u`, `me`, `RUNNER`, `you`) in tests, code and messages. In prose and messages that was 3, all placeholders the list must hold.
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

Behaviour 1 of 6 is built, at 2f2cef43 on 833f9c6c, branch feat/private-run-files-s4. No reviewer has run and no gate has run. The full suite was on hold when this was written (another landing needed a quiet machine): run named files only until the co-pilot lifts it.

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

### Not done: B2 to B6, with the design settled on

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
- Old-style runs stay as they are.

**B6 (run).** A whole slice and landing in a throwaway repository against a scratch bare remote, a scratch deck and a temporary `PILOT_DECK_DIR`, with this worktree's pilot; never `pilot land` or `pilot integrate` on a real repository, never the live deck. Count paths under `docs/design` over every commit of every pushed branch, not only the tips. Importing `deck/testUtils.mjs` clears `PILOT_DECK_DIR`, so set it after that import.

### Statistics

- `review-stats`: a commit `feat(<slug>): S<n> …` with no `Review:` line takes those lines from `storedRun`'s `trailers[S<n>].lines`.
- `audit-spend` `recordsAtHead`: add `storedRecords`, newest per slug, since a moved run can be in both places.
- `analytics`: the `docs/design` record if it is there, else the stored one. Outside a repository `storedKey` throws (git exit 128): keep today's "No slice table" line.

### Then

1. The header comments of `integrate.mjs`, `handoff.mjs` and `worktrees.mjs`.
2. Measure `scripts/test/private-run.test.mjs` with `node scripts/gate.mjs <file>` (one file, not the suite) and raise both ceilings in `scripts/gate.mjs` with a dated note.
3. The slice's named tests, plus `integrate*`, `land*`, `handoff*`, `worktrees*`, `review-stats`, `audit-spend-runs`, `plan-home` and `store-bundle`. A bare `node --test` needs `PILOT_BRANCH=pilot`.
4. One `pilot:typescript-reviewer`.
5. A final commit with the slice subject, `feat(private-run-files): S4 a run integrates and lands with no plan in the repository`.

This slice's required reading (integrate, land, worktrees, handoff, statistics, their tests) took nearly a whole context before the first edit. If it is re-cut, B2 to B4 and B5 plus statistics split cleanly.

### For S6 and S9

- S9: the crew must send `artefact: plans/<slug>/architecture.md` with the first `deck_status` naming a worktree, or the record goes into the worktree (the default above).
- S9: these texts still name `docs/design/<slug>/run.json`: `deck/tools.mjs:273`, `hooks/context-size-guard.js:394`, `skills/pilot-concluding` (`humanSteps`), `skills/pilot-context-full`, `skills/pilot-slices`, `agents/pilot-qa.md:105`, `skills/audit/areas/rederived.md:25`.
- S9: commits that agents write by hand on the branch, such as QA fixes, are not filtered by `publicTrailers`.
- S6: its check belongs before `pushHead` in `integrate` and `pushFeature` in `land`.
