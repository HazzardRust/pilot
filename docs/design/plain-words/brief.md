# Standing brief: plain-words

## Repository
`C:/Users/jrylk/Projects/pilot`. It is the shared checkout and sits on `main`, far behind; never work in it.

## Base and PR target
The base is `feat/cloudflare-security-audit` (36102bf0 at the plan), as `pilot base` printed. `feat/plain-words` is cut from `design/plain-words`. When the base moves, `feat/plain-words` follows by a plain `git merge origin/<base>`, never by rebasing a pushed branch. The feature PR targets the base the run record holds. A slice is a pushed branch `slice/plain-words-s<n>` in the worktree `pilot-plain-words-s<n>`, made with `pilot worktrees add --run plain-words`. A fresh worktree has no node_modules, so run `npm ci --ignore-scripts` there before the first test. S4 and S5 start only after feat/fewest-user-steps has landed and been merged into `feat/plain-words`.

## Remote
Remote: origin

## Gate
`pilot test` (`npm test`, `node scripts/gate.mjs`) runs past the 600 s tool timeout, so run it with `run_in_background`. `npm run test:changed` is the slice selection. Never touch the user's deck on port 4321: a scratch deck uses a temp `PILOT_DECK_DIR` and its own port. Every deck file stays at most 800 lines (`deck/test/facades.test.mjs`).

## Known flaky tests
- `pilot checks` reports a cancelled CI run as red.
- `deck/server-routes.mjs` and `deck/store-runs.mjs` are at 799 of the 800-line facade bar, and `deck/store-items.mjs` is at 792. No slice here adds a line to them.
- Prompt pins have little headroom (tokens): explorer 0.25, qa 1, pilot 5.5, architect 8.75.
- Record any other flaky test, with evidence, as a friction row.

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
- A slice: `feat(plain-words): S<n> <title>`, the title lower-case first.
- A fix round: `fix(plain-words): <what>`.
- The feature PR: `feat(plain-words): gate 2 answers better or worse, be honest, and every agent writes plainly`.
