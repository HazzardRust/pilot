# Standing brief: stoppers-recount

## Repository
`C:/Users/jrylk/Projects/pilot`. This is the shared checkout; never work in it.

## Base and PR target
The base is `feat/blocking-bar` (6a022d8a), as `pilot base` printed at the start of the run and the pilot confirmed. `pilot base` may now print `hazzardrust-pilot`; blocking-bar's signed gate2 is queued to land there. Keep `feat/blocking-bar` until it lands: S3 uses its `defaultable` (`deck/store-defaults.mjs`). `feat/stoppers-recount` is cut from `design/stoppers-recount`, which sits on that base. When the base moves, or once blocking-bar lands on `hazzardrust-pilot`, `feat/stoppers-recount` follows with a plain `git merge origin/<base>`, never a rebase of a pushed branch. The feature PR targets the base. A slice is a pushed branch `slice/stoppers-recount-s<n>` in worktree `pilot-stoppers-recount-s<n>`, made with `pilot worktrees add --run stoppers-recount`. Run `npm ci` there before the first test.

## Remote
Remote: origin

## Gate
`npm test` (`node scripts/gate.mjs`). It takes 8-12 minutes, past the 600 s tool timeout, so run it with `run_in_background`.
- `npm run test:changed` is the slice selection. It defers to the full suite past a 24000-character argv.
- A test that walks directories must be listed in `TREE_TESTS` in `scripts/select-tests.mjs`.
- Never touch the user's deck on port 4321 or `~/.claude/pilot`. A run on real data uses a temp copy of the store (`PILOT_DECK_DIR=$T`), removed after, never committed.

## Known flaky tests
- `scripts/test/debug-repo.test.mjs`: timing; it failed once under full-suite load (blocking-bar S5 hardens it).
- `deck/test/view-pool-failure.test.mjs`: the hang test under load (fixed on feat/view-pool-flake, landing).

## Commit trailer
```
Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01NXgSFs3ENpVy1JNrAn5rDc
```

## PR footer
```
🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NXgSFs3ENpVy1JNrAn5rDc
```

## Live root
```
C:\Users\jrylk\.claude\pilot\live untrusted
```

## PR titles
- A slice: `feat(stoppers-recount): S<n> <title>`, the title lower-case first.
- A fix round: `fix(stoppers-recount): <what>`.
- The feature PR: `feat(stoppers-recount): pilot stoppers recounts the stopper ledger over deck.json and its archives`.
