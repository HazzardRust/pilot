# Standing brief: lost-reply-recovered

## Repository
`C:/Users/jrylk/Projects/pilot`. This is the shared checkout and is far behind; never work in it.

## Base and PR target
The base is `hazzardrust-pilot` (aeb845f9), as `pilot base` printed; `feat/lost-reply-recovered` is cut from `design/lost-reply-recovered`, which sits on it. When the base moves, `feat/lost-reply-recovered` follows by a plain `git merge origin/hazzardrust-pilot`, never a rebase of a pushed branch. The feature PR targets `hazzardrust-pilot`. A slice is a pushed branch `slice/lost-reply-recovered-s<n>` in worktree `pilot-lost-reply-recovered-s<n>`, made with `pilot worktrees add --run lost-reply-recovered`; run `npm ci` there before the first test.

## Remote
Remote: origin

## Gate
`npm test` (`node scripts/gate.mjs`), past the 600 s tool timeout: run it with `run_in_background`. `npm run test:changed` is the slice selection; `npm run test:quiet` the full gate with a quieter reporter. Run `node --test scripts/test/vocabulary-guard.test.mjs` on its own before pushing. Never touch the user's deck on port 4321 or its store (`C:/Users/jrylk/.claude/pilot/deck.json`, read-only for the recount): a scratch session uses a temp `PILOT_DECK_DIR` and its own port.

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
- A slice: `feat(lost-reply-recovered): S<n> <title>`, the title lower-case first.
- A fix round: `fix(lost-reply-recovered): <what>`.
- The feature PR: `feat(lost-reply-recovered): A delivered reply nobody read is recovered`.
