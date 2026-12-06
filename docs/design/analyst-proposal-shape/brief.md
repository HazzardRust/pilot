# Standing brief: analyst-proposal-shape

## Repository
`C:/Users/jrylk/Projects/pilot`. This is the shared checkout; never work in it.

## Base and PR target
The base is `hazzardrust-pilot` (dc4871c4), as `pilot base` printed. `feat/analyst-proposal-shape` is cut from `design/analyst-proposal-shape`, which sits on that base. When the base moves, `feat/analyst-proposal-shape` follows with a plain `git merge origin/hazzardrust-pilot`, never a rebase of a pushed branch. The feature PR targets `hazzardrust-pilot`. A slice is a pushed branch `slice/analyst-proposal-shape-s<n>` in worktree `pilot-analyst-proposal-shape-s<n>`, made with `pilot worktrees add --run analyst-proposal-shape`. Run `npm ci` there before the first test.

## Remote
Remote: origin

## Gate
`npm test` (`node scripts/gate.mjs`). It runs past the 600 s tool timeout, so run it with `run_in_background`.
- `npm run test:changed` is the slice selection.
- Run `node --test scripts/test/vocabulary-guard.test.mjs` on its own before pushing.
- Never touch the user's deck on port 4321. A scratch deck uses a temp `PILOT_DECK_DIR` and its own port.

## Known flaky tests
- None known on the base (view-pool-flake and blocking-bar's bench bound have landed).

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
- A slice: `feat(analyst-proposal-shape): S<n> <title>`, the title lower-case first.
- A fix round: `fix(analyst-proposal-shape): <what>`.
- The feature PR: `feat(analyst-proposal-shape): proposals lead with the question and the decisions, stats after`.
