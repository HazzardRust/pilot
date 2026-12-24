# Notes: probes behind the findings

All read-only on the repository, at f1eaf935, 2026-12-24, on this machine.

- **F1, F2, F5** `git grep -nE 'docs/design|docs.,.*design' origin/hazzardrust-pilot -- deck/*.mjs hooks/*.js scripts/*.mjs agents skills/*/SKILL.md bin`, then each hit read.
- **F3** A scratch script: 8 processes, each saving its own folder 12 times into one new git repository.
  - `git add` + `git commit -- <folder>`: `plain saves 96 commits 29 failed 82 8344 ms`.
  - The same inside a `mkdir` lock: `locked saves 96 commits 96 failed 0 78327 ms`.
  - A `pre-push` hook that exits 1, `git push -q ../bare HEAD:refs/heads/x`: `private plans are never pushed`, exit 1.
- **F4** In this worktree while its HEAD was the base's own commit: `pilot test --since origin/hazzardrust-pilot` printed `tests green: 616 pass, 0 fail; selected 46 of 876 test files`. `pilotLineage` (`scripts/pilot-branch.mjs:284`) returns `copies: 0` with `tip` true when the branch has no commit of its own. `syncFeaturePr` returns `no PR: <head> already on <base>` through `landedOn`. `stateOf` in `scripts/worktrees.mjs` was read, not run.
- **F6** `git log origin/hazzardrust-pilot --since=2026-11-24 --no-merges -p -U0 -- . ':!docs/design' ':!vendor'`, each added line and message line matched for a user folder (3 spellings) and an address, reserved example domains and `noreply` left out. 92,565 code, 13,723 message and 11,458 prose lines. Hits: 3 in test code with the user's own name; the other 47 were placeholder or runner names (`x`, `u`, `me`, `RUNNER`, `you`) in tests, code and messages. In prose and messages that was 3, all placeholders the list must hold.
- **F8** `git ls-files docs/design | wc -l` 2192; folders 237; `du -sh` 17M; `git grep -lE 'docs/design|\.\./design' -- docs/adr | wc -l` 207.
- **F9** Open tickets of the deck store, their `plan.artefact`.

Friction: the code names the plan path in three spellings (a string, `path.join` parts, a glob), so one grep misses some.
