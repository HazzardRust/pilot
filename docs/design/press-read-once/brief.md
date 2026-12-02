# Standing brief: press-read-once

## Repository
`C:/Users/jrylk/Projects/pilot`. This is the shared checkout; never work in it.

## Base and PR target
The base is `feat/press-read-once`, cut from `design/press-read-once`, which is itself on `origin/hazzardrust-pilot` (80bddec5). The feature PR targets `hazzardrust-pilot`. A slice is a pushed branch `slice/press-read-once-s<n>` in worktree `pilot-press-read-once-s<n>`; run `npm ci` there before the first test.

## Remote
Remote: origin

## Gate
`npm test` (`node scripts/gate.mjs`). `deck/test/facades.test.mjs` fails any deck file over 800 lines. `server-routes.mjs` and `server-wait.mjs` are at 799 (L4). Slice diff limit: 400 changed lines.

## Known flaky tests
`doctor-worktrees.test` and `gate2-base.test` go red under heavy parallel load and green alone.

## Landing-order risk
deck-store-speed (`feat/deck-store-speed`) also edits `deck/server-routes.mjs` (the record route) and `scripts/bench-deck.mjs` (`--record`). Whichever run lands second merges the two.

## Commit trailer
```
Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01NXgSFpqUdj1dNXfoGcHHUw
```

## PR footer
```
🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NXgSFpqUdj1dNXfoGcHHUw
```

## Live root
C:\Users\jrylk\.claude\pilot\live untrusted

## PR titles
- Slice: `feat(press-read-once): S1 a press's page refetches read the store once`, `feat(press-read-once): S2 each change notice names its source`
- Fix round: `fix(press-read-once): <what>`
- Feature: `feat(press-read-once): a press's refetches read the store once`
