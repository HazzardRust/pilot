# Standing brief: wait-notices

## Repository
`C:/Users/jrylk/Projects/pilot`. This is the shared checkout, far behind; never work in it.

## Base and PR target
The base is `feat/wait-notices`, cut from `design/wait-notices` after press-read-once landed on `origin/hazzardrust-pilot` (L1). The feature PR targets `hazzardrust-pilot`. The slice is a pushed branch `slice/wait-notices-s1` in worktree `pilot-wait-notices-s1`. Fresh worktrees have no `node_modules`, so run `npm ci` there first.

## Neighbour
press-read-once must be on `hazzardrust-pilot` before S1 starts. It tags `agents.mjs`' four `announce` calls and adds the `/api/health` `notices` tally and `bench-deck.mjs --press`, which this run's evidence reads. Check with `git merge-base --is-ancestor origin/feat/press-read-once origin/hazzardrust-pilot`.

## Remote
Remote: origin

## Gate
`npm test` (`node scripts/gate.mjs`). The full suite takes about 12 min, past the 600 s tool timeout: run it with `run_in_background`. `deck/test/facades.test.mjs` fails a deck file over 800 lines, and the bar counts one more than `wc -l`. The vocabulary guard's `check <paths>` reads tracked files only, so `git add` before running it. Slice diff limit: 400 changed lines.

## Known flaky tests
- `deck/test/view-pool-failure.test.mjs:53`
- run-look "a 6 s deck still says why" (ubuntu, 4999 ms against 5000)
- Rune `hover::tab_order_reaches_the_reply_buttons_and_returns` (5 s timeout, failed once on the pilot tip)

## Commit trailer
```
Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01NXgSFruvq9XekXYorRZrAj
```

## PR footer
```
🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NXgSFruvq9XekXYorRZrAj
```

## Live root
C:\Users\jrylk\.claude\pilot\live untrusted

## PR titles
- Slice: `feat(wait-notices): S1 waiting agents stop refreshing every tab`
- Fix round: `fix(wait-notices): <what>`
- Feature: `feat(wait-notices): wait loops stop flickering the deck`
