# Standing brief: handoff-trace

## Repository
`C:/Users/jrylk/Projects/pilot`. It is the shared checkout; never work in it.

## Base and PR target
The base is `hazzardrust-pilot` (3f939557 at the plan; dc4871c4 merged into `feat/handoff-trace` at a38424c5 before S1), as `pilot base` printed. `feat/handoff-trace` is cut from `design/handoff-trace`, which sits on it. When the base moves, `feat/handoff-trace` follows by a plain `git merge origin/hazzardrust-pilot`, never by rebasing a pushed branch. The feature PR targets `hazzardrust-pilot`. A slice is a pushed branch `slice/handoff-trace-s<n>` in the worktree `pilot-handoff-trace-s<n>`, made with `pilot worktrees add --run handoff-trace`. A fresh worktree has no node_modules, so run `npm ci --ignore-scripts` there before the first test.

## Remote
Remote: origin

## Gate
`npm test` (`node scripts/gate.mjs`) runs past the 600 s tool timeout, so run it with `run_in_background`. `npm run test:changed` is the slice selection. Run `node --test scripts/test/vocabulary-guard.test.mjs` on its own before pushing. Never touch the user's deck on port 4321: a scratch deck uses a temp `PILOT_DECK_DIR` and its own port.

## Known flaky tests
Under load: the rune layout test and the view-pool hung-worker test. A red on either alone is re-run once before it is called a failure.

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
- A slice: `feat(handoff-trace): S<n> <title>`, the title lower-case first.
- A fix round: `fix(handoff-trace): <what>`.
- The feature PR: `feat(handoff-trace): record why a hand-off failed and how long the deck read took`.
