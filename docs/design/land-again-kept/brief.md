# Standing brief: land-again-kept

## Repository
`C:/Users/jrylk/Projects/pilot`. This is the shared checkout and is far behind; never work in it.

## Base and PR target
The base is `hazzardrust-pilot` (aeb845f9), as `pilot base` printed; `feat/land-again-kept` is cut from `design/land-again-kept`, which sits on it. When the base moves, `feat/land-again-kept` follows by a plain `git merge origin/hazzardrust-pilot`, never a rebase of a pushed branch. The feature PR targets `hazzardrust-pilot`. A slice is a pushed branch `slice/land-again-kept-s<n>` in worktree `pilot-land-again-kept-s<n>`, made with `pilot worktrees add --run land-again-kept`; run `npm ci` there before the first test.

## Remote
Remote: origin

## Gate
`npm test` (`node scripts/gate.mjs`), past the 600 s tool timeout: run it with `run_in_background`. `npm run test:changed` is the slice selection; `npm run test:quiet` the full gate with a quieter reporter. Run `node --test scripts/test/vocabulary-guard.test.mjs` on its own before pushing. A direct `node --test` of integrate, land or lineage tests needs `PILOT_BRANCH=pilot`. Land tests use scratch bare origins under `os.tmpdir()` and a faked `gh`; nothing reaches a real remote. Never touch the user's deck on port 4321: a scratch session uses a temp `PILOT_DECK_DIR` and its own port.

## Known flaky tests
- `deck/test/usage.test.mjs` "in 2 hrs".
- `deck/test/run.test.mjs` "a session that ends while the wrapper waits for the marker stops the wait" (timing; passes alone).
- `deck/test/idle-wake.test.mjs` "a parked wait wakes": red after 10:20 UTC until ci-green lands.
- `hooks/test/inbox.test.js:1439` gate-wait on Windows.
- `npm test`'s default reporter has died with no summary: use `npm run test:quiet`.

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
- A slice: `feat(land-again-kept): S<n> <title>`, the title lower-case first.
- A fix round: `fix(land-again-kept): <what>`.
- The feature PR: `feat(land-again-kept): Land again keeps the resolution`.
