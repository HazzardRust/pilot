# Standing brief: standing-lander

## Repository
`C:/Users/jrylk/Projects/pilot`. It is the shared checkout; never work in it.

## Base and PR target
The base is `feat/deck-shows-every-ask` (32e6ab2c at the plan, concluding itm_0fb3c651062f), as `pilot base` prints it. `feat/standing-lander` is cut from `design/standing-lander`. When the base moves, or the base lands and the pilot branch becomes the base, `feat/standing-lander` follows by a plain `git merge <remote>/<base>`, never by rebasing a pushed branch. The feature PR targets the base `pilot base` names at the time. S1 and S2 start only once steps-thread-explorer (#241, `feat/steps-thread-explorer`) is merged into `feat/standing-lander`, through its landing on the pilot branch. A slice is a pushed branch `slice/standing-lander-s<n>` in the worktree `pilot-standing-lander-s<n>`, made with `pilot worktrees add --run standing-lander`, one worktree at a time. A fresh worktree has no node_modules: run `npm ci` there before the first test.

## Remote
Remote: origin

## Gate
`pilot test` (`npm test`, `node scripts/gate.mjs`) runs past the 600 s tool timeout, so run it with `run_in_background`. `pilot test --since <remote>/<base>` is the slice selection. Never touch the user's deck on port 4321: a scratch deck uses a temp `PILOT_DECK_DIR`, its own port and a scratch remote; never a real landing as a test.

## Known flaky tests
- The full `pilot test` can fail while the live deck writes `deck.json`; rerun once.
- Wording tests (`hidden-spawns`, `three-lanes-wording`) trip on prose edits in agents and skills.
- The Windows CI spawn ceiling in `scripts/gate.mjs` trips when tests add process starts: stub every spawn.
- Add worktrees one at a time.

## Commit trailer
```
Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01NXgSFp79SgrLA8H63dAqCW
```

## PR footer
```
🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NXgSFp79SgrLA8H63dAqCW
```

## Live root
```
C:\Users\jrylk\.claude\pilot\live untrusted
```

## PR titles
- Slice: `feat(standing-lander): S<n> <title>`, the title lower-case first.
- Fix round: `fix(standing-lander): <what>`.
- Feature: `feat(standing-lander): the deck starts one lander that lands every signed gate 2`.
