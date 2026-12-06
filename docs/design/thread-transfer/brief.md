# Standing brief: thread-transfer

## Repository
`C:/Users/jrylk/Projects/pilot`. This is the shared checkout and is far behind; never work in it.

## Base and PR target
The base is `hazzardrust-pilot` (60573486, lost-reply-recovered merged), cut there rather than `pilot base`'s `feat/handoff-trace` (A3). `feat/thread-transfer` is cut from `design/thread-transfer`. When the base moves, `feat/thread-transfer` follows by a plain `git merge origin/hazzardrust-pilot`, never a rebase of a pushed branch. The feature PR targets `hazzardrust-pilot`. A slice is a pushed branch `slice/thread-transfer-s<n>` in worktree `pilot-thread-transfer-s<n>`, made with `pilot worktrees add --run thread-transfer`; run `npm ci` there before the first test.

## Remote
Remote: origin

## Gate
`npm test` (`node scripts/gate.mjs`), past the 600 s tool timeout: run it with `run_in_background`. `npm run test:changed` is the slice selection; `npm run test:quiet` the full gate with a quieter reporter. Run `node --test scripts/test/vocabulary-guard.test.mjs` on its own before pushing. Never touch the user's deck on port 4321 or its store (`C:/Users/jrylk/.claude/pilot/deck.json`): a scratch session uses a temp `PILOT_DECK_DIR` and its own port. `deck/items.mjs`, `deck/store-items.mjs`, `deck/server-wait.mjs` sit at 798-799 of the 800-line bar.

## Known flaky tests
- `deck/test/classifier-log.test.mjs` "under 50 ms" findCredential tests.
- Rust `queue::a_failed_post_comes_back_through_settle` on windows-latest.
- spawn/git ceilings drift 2-5 run to run.
- The deck's secret filter refuses posts with words like "guard tokens".

## Commit trailer
```
Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01NXgSFqquige3AMug6Bhovd
```

## PR footer
```
🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NXgSFqquige3AMug6Bhovd
```

## Live root
```
C:\Users\jrylk\.claude\pilot\live untrusted
```

## PR titles
- A slice: `feat(thread-transfer): S<n> <title>`, the title lower-case first.
- A fix round: `fix(thread-transfer): <what>`.
- The feature PR: `feat(thread-transfer): A thread's owner can transfer it to another agent`.
