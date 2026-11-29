# steps-done-prune design notes

## The sweep, if A1 opens it

Probe over origin, 2026-11-29 (`refs/remotes/origin`, `runOwns` from `scripts/run-names.mjs`): 75 known runs, 73 with
`feat/<s>` an ancestor of `origin/hazzardrust-pilot`, 26 non-feat branches those runs own and merged, 3 unmerged,
2 unowned (`fix/ledger-append-only`, `fix/wait-50`).

Sketch, not cut:

- Seam `scripts/run-names.mjs`: `sweeps(branch, known, landed) -> boolean`, pure: some landed run owns it, never
  `feat/`. `landed` = known runs whose `feat/<s>` is an ancestor of the run remote's pilot branch (git only, B2 default;
  deck run records rejected: `land.mjs` reads no deck).
- `scripts/land.mjs` `deleteRunBranches`: a second `deleteMerged` with `select: sweeps`, `into: <pilot>`, after the
  own-run pass; its lines `swept: …` / `kept: …`; a throw is `sweep failed: <why>`, never a failed landing.
- Live-run guard: a branch with zero commits cut from an older pilot tip is an ancestor of pilot; it is taken only
  if its owner is landed, and a live run's `feat/<s>` is not an ancestor of pilot, so its branches are never swept.
- `scripts/test/land-prune.test.mjs:91` pins "another run's branches are untouched"; the sweep rewrites that test.
- Amends ADR 0228 L10. Reach fork for the user: remote only (default, as `pilot branches prune`) vs local refs too.
