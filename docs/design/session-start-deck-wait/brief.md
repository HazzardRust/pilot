# Standing brief: session-start-deck-wait

## Repository
`C:/Users/jrylk/Projects/pilot`. This is the shared checkout and is far behind; never work in it.

## Base and PR target
The base is `hazzardrust-pilot` (aeb845f9), as `pilot base` printed; `feat/session-start-deck-wait` is cut from `design/session-start-deck-wait`, which sits on it. When the base moves, `feat/session-start-deck-wait` follows by a plain `git merge origin/hazzardrust-pilot`, never a rebase of a pushed branch. The feature PR targets `hazzardrust-pilot`. A slice is a pushed branch `slice/session-start-deck-wait-s<n>` in worktree `pilot-session-start-deck-wait-s<n>`, made with `pilot worktrees add --run session-start-deck-wait`; run `npm ci` there before the first test.

## Remote
Remote: origin

## Gate
`npm test` (`node scripts/gate.mjs`), past the 600 s tool timeout: run it with `run_in_background`. `npm run test:changed` is the slice selection; `npm run test:quiet` the full gate with a quieter reporter. Run `node --test scripts/test/vocabulary-guard.test.mjs` on its own before pushing. Never touch the user's deck on port 4321: a scratch session uses a temp `PILOT_DECK_DIR` and its own port.

## Known flaky tests
- `deck/test/slow-read.test.mjs` on windows-latest, red under load (about 1 in 40 locally), reported by the handoff-trace co-pilot, unverified.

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
- A slice: `feat(session-start-deck-wait): S<n> <title>`, the title lower-case first.
- A fix round: `fix(session-start-deck-wait): <what>`.
- The feature PR: `feat(session-start-deck-wait): session start waits for the deck`.
