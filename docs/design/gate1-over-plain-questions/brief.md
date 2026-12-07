# Standing brief: gate1-over-plain-questions

## Repository
`C:/Users/jrylk/Projects/pilot`. It is the shared checkout; never work in it.

## Base and PR target
The base is `hazzardrust-pilot` (aeb845f9 at the plan, merged into `design/gate1-over-plain-questions` at 7595f86a), as `pilot base` printed. `feat/gate1-over-plain-questions` is cut from `design/gate1-over-plain-questions`, which sits on it. When the base moves, `feat/gate1-over-plain-questions` follows by a plain `git merge origin/hazzardrust-pilot`, never by rebasing a pushed branch. The feature PR targets `hazzardrust-pilot`. A slice is a pushed branch `slice/gate1-over-plain-questions-s<n>` in the worktree `pilot-gate1-over-plain-questions-s<n>`, made with `pilot worktrees add --run gate1-over-plain-questions`. A fresh worktree has no node_modules, so run `npm ci --ignore-scripts` there before the first test.

## Remote
Remote: origin

## Gate
`npm test` (`node scripts/gate.mjs`) runs past the 600 s tool timeout, so run it with `run_in_background`. `npm run test:changed` is the slice selection. Run `node --test scripts/test/vocabulary-guard.test.mjs` on its own before pushing. Never touch the user's deck on port 4321: a scratch deck uses a temp `PILOT_DECK_DIR` and its own port.

## Known flaky tests
Under load: the rune layout test and the view-pool hung-worker test. A red on either alone is re-run once before it is called a failure. `deck/test/slow-read.test.mjs` "a daemon read reaches deck.log" is red on windows-latest on `feat/handoff-trace` and is being fixed there; a red on it alone is not this run's.

## Commit trailer
```
Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01NXgSFr1CZFVHNwdiH1tkuJ
```

## PR footer
```
🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NXgSFr1CZFVHNwdiH1tkuJ
```

## Live root
```
C:\Users\jrylk\.claude\pilot\live untrusted
```

## PR titles
- A slice: `feat(gate1-over-plain-questions): S<n> <title>`, the title lower-case first.
- A fix round: `fix(gate1-over-plain-questions): <what>`.
- The feature PR: `feat(gate1-over-plain-questions): gate 1 posts over plain questions; the press waits`.
