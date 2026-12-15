# Standing brief: stoppers-reasons

## Repository
`C:/Users/jrylk/Projects/pilot`. This is the shared checkout; never work in it.

## Base and PR target
The base is `hazzardrust-pilot` (aeb845f9), as `pilot base` printed. `feat/stoppers-reasons` is cut from `design/stoppers-reasons`, which sits on that base. When the base moves, `feat/stoppers-reasons` follows by a plain `git merge origin/hazzardrust-pilot`, never by rebasing a pushed branch. The feature PR targets `hazzardrust-pilot`.

A slice is a pushed branch `slice/stoppers-reasons-s<n>` in the worktree `pilot-stoppers-reasons-s<n>`, made with `pilot worktrees add --run stoppers-reasons`. A fresh worktree has no node_modules, so run `npm ci` there before the first test.

S2 imports `REASON` from `hooks/lib/wrapper-log.js`, which exists only once handoff-trace (`feat/handoff-trace`) has landed on the base. Start S2 only after that, and after merging the base into feat.

## Remote
Remote: origin

## Gate
`npm test` (`node scripts/gate.mjs`) runs past the 600 s tool timeout, so run it with `run_in_background`. `npm run test:changed` is the slice selection. Run `node --test scripts/test/vocabulary-guard.test.mjs` on its own before pushing.

Never read or touch the user's live store or deck on port 4321. A live run of `pilot stoppers` uses a temp copy of `~/.claude/pilot` as `PILOT_DECK_DIR`.

## Known flaky tests
handoff-trace's Windows-only slow-read test on windows-latest CI is red under load and green on re-run at 4db3985. Its S4 addresses the cause.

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
- A slice: `feat(stoppers-reasons): S<n> <title>`, the title lower-case first.
- A fix round: `fix(stoppers-reasons): <what>`.
- The feature PR: `feat(stoppers-reasons): pilot stoppers says why C6 and C7 stopped`.
