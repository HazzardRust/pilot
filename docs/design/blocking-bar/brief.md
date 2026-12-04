# Standing brief: blocking-bar

## Repository
`C:/Users/jrylk/Projects/pilot`. This is the shared checkout; never work in it.

## Base and PR target
The base is `hazzardrust-pilot` (cf04318c), as `pilot base` printed. `feat/blocking-bar` is cut from `design/blocking-bar`, which sits on that base. When the base moves, `feat/blocking-bar` follows with a plain `git merge origin/hazzardrust-pilot`, never a rebase of a pushed branch. The feature PR targets `hazzardrust-pilot`. A slice is a pushed branch `slice/blocking-bar-s<n>` in worktree `pilot-blocking-bar-s<n>`, made with `pilot worktrees add --run blocking-bar`. Run `npm ci` there before the first test.

## Remote
Remote: origin

## Gate
`npm test` (`node scripts/gate.mjs`). It runs past the 600 s tool timeout, so run it with `run_in_background`.
- `npm run test:changed` is the slice selection.
- Run `node --test scripts/test/vocabulary-guard.test.mjs` on its own before pushing.
- `three-lanes-wording` forbids the bare stage colours in co-pilot prose.
- Never touch the user's deck on port 4321. A scratch deck uses a temp `PILOT_DECK_DIR` and its own port.

## Known flaky tests
- The view-pool hung-worker test (ticket itm_0385640d8802).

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
- A slice: `feat(blocking-bar): S<n> <title>`, the title lower-case first.
- A fix round: `fix(blocking-bar): <what>`.
- The feature PR: `feat(blocking-bar): blocking questions only with a stated bar; Blocked: steps default to Skip it`.
