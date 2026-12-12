# Design notes: land-pulls-main

- 2026-12-07 merge step: no other red ticket shares the land path (`itm_b268968b0db0`, merged none).
- `pilot land` ran a sync until ADR 0167 (2026-10-19) removed it; this run puts a main step back, through `sync()`.
- `remoteDefaultBranch` is `oncePerRunner`: `assertPushable` at the landing's start already asks it on the view, so
  `sync`'s read costs no spawn when it is handed the same view.
- `mergeIntoPilot` re-checks ancestry; `sync` returning early on a contained main saves that spawn.
- `land-pin.test.mjs` reads 30 git spawns under bare `node --test` here, on the base and on `origin/hazzardrust-pilot`;
  CI's gate run 47482815472 at cdd453a fails only on the glossary test.
- The deck's Land again accepts any worktree of the repository as the kept dir (`keptWorktree`), so `-sync` works.
