# Standing brief: bypass-discoverable

## Repository
`C:/Users/jrylk/Projects/pilot` (GitHub `HazzardRust/pilot`). Never work in the shared checkout.

## Base and PR target
The base is `hazzardrust-pilot` (176be973), as `pilot base` printed: `base hazzardrust-pilot 176be973 (CI red at 176be97: gate (windows-latest), gate (macos-latest), gate (ubuntu-latest))`; `main` checked that red against `gh run list`: the push and pull_request Gate runs on 176be973 are `success`, the only non-success a cancelled duplicate. `feat/bypass-discoverable` is cut from `design/bypass-discoverable`. When the base moves, `feat/bypass-discoverable` follows with `git merge origin/hazzardrust-pilot`, never a rebase of a pushed branch. The feature PR targets the base. A slice is a pushed branch `slice/bypass-discoverable-s<n>` in worktree `pilot-bypass-discoverable-s<n>`, made with `pilot worktrees add --run bypass-discoverable`.

## Remote
Remote: origin

## Gate
- A fresh worktree needs `npm ci` before anything runs.
- `npm run test:quiet` for the full suite (`npm test`'s default reporter has died with no summary); one file: `node --test <file>`; slice selection: `npm run test:changed`. No lint script.
- The gate pins spawn and git ceilings (`scripts/gate.mjs`); a new test that spawns git moves them: report the delta.
- Live verification: the worktree's own `bin/pilot.mjs` in scratch git repos with a scratch home, never the user's deck on 4321 and never `~/.claude/pilot`.

## Known flaky tests
- `deck/test/usage.test.mjs` "in 2 hrs".
- `deck/test/run.test.mjs` "a session that ends while the wrapper waits for the marker stops the wait" (timing, passes alone).
- `deck/test/idle-wake.test.mjs` "a parked wait wakes".
- `hooks/test/inbox.test.js:1439` gate-wait on Windows.
- "the cap holds" 60 s timeout (green alone).

## Commit trailer
```
Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01NXgSFoksYpz2KnBjTkiWkn
```

## PR footer
```
🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NXgSFoksYpz2KnBjTkiWkn
```

## Live root
C:\Users\jrylk\.claude\pilot\live untrusted

## PR titles
- Slice: `feat(bypass-discoverable): S<n> <title>`, the title lower-case first.
- Fix round: `fix(bypass-discoverable): <what>`.
- Feature PR: `feat(bypass-discoverable): the bypass opt-in is named where a user meets the pilot`.
