# Standing brief: steps-thread-explorer

## Repository
`C:/Users/jrylk/Projects/pilot`. The shared checkout; never work in it.

## Base and PR target
Base `hazzardrust-pilot` (176be973; its CI red is a cancelled duplicate, the Gate runs are green). `feat/steps-thread-explorer` is cut from `design/steps-thread-explorer`; it follows the base by `git merge origin/hazzardrust-pilot`, never a rebase of a pushed branch. The feature PR targets `hazzardrust-pilot`. A slice is `slice/steps-thread-explorer-s<n>` in worktree `pilot-steps-thread-explorer-s<n>`, made with `pilot worktrees add --run steps-thread-explorer`; run `npm ci` there first. Thread-transfer lands before this run (A7): S3 builds on its `deck/items-pass.mjs` once merged.

## Remote
Remote: origin

## Gate
`npm test` (`node scripts/gate.mjs`), past the 600 s tool timeout: run it with `run_in_background`; `npm run test:quiet` for the full gate quietly, `npm run test:changed` for the slice. The gate pins spawn/git ceilings that new spawning tests move: stub every spawn. Never touch the user's deck on port 4321 or its store; a scratch deck uses a temp `PILOT_DECK_DIR` and its own port. Files the Write tool creates are CRLF until re-checked out as LF. `deck/items.mjs` (799), `deck/store-runs.mjs` (795), `deck/server-routes.mjs` (790) sit near the 800-line bar. Evidence trailers read `Evidence: B<n> test: <what was seen>`.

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
```
C:\Users\jrylk\.claude\pilot\live untrusted
```

## PR titles
- A slice: `feat(steps-thread-explorer): S<n> <title>`, the title lower-case first.
- A fix round: `fix(steps-thread-explorer): <what>`.
- The feature PR: `feat(steps-thread-explorer): Steps thread takes replies, answered by an explorer`.
