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
