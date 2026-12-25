# private-run-files: implementer brief

## Repository

C:/Users/jrylk/Projects/pilot (never work in the shared checkout)

## Base

feat/private-run-files, cut from hazzardrust-pilot (f1eaf935). PR target of the feature: hazzardrust-pilot.

## Remote

Remote: origin

## Gate command

`npm test` (runs `node scripts/gate.mjs`); `pilot test --since origin/hazzardrust-pilot` for the run's ledger. Only the gate sets `PILOT_BRANCH`, so a bare `node --test` fails falsely on landing tests. ESLint has no config here. A new worktree has no `node_modules`: run `npm ci` first.

## Known flaky tests

run-look's "a start with no deck reports in after the bound": failed once on Ubuntu CI, cause not confirmed.

## QA environment

Copies only (A6): a scratch deck on a copy of the store, a throwaway repository, a copy of pilot's own. Never the live deck, never `pilot plan move` on a real repository.

## Line bars

800 lines a file, checked by `scripts/test/line-bar.test.mjs`. With 3aff3f84 merged in: `deck/doctor.mjs` 799, `deck/store-items.mjs` 798, `deck/store-runs.mjs` 797, `scripts/integrate.mjs` 792, `deck/server-tools.mjs` 785, `deck/items.mjs` 783, `hooks/session-handoff.js` 759; outside our slices, `deck/server-wait.mjs` 799 and `deck/server-routes.mjs` 798. Recount after each base merge.

## Commit trailer

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>

## PR footer

🤖 Generated with [Claude Code](https://claude.com/claude-code)

## Live root

C:\Users\jrylk\.claude\pilot\live untrusted

## PR titles

- Slice: `feat(private-run-files): S<n> <title>`, the title lower-case first.
- Fix round: `fix(private-run-files): <what>`
- Feature PR: `feat(private-run-files): private run files`
