# Standing brief: fewest-user-steps

## Repository
`C:/Users/jrylk/Projects/pilot`. It is the shared checkout and sits on `main`, 626 commits behind; never work in it.

## Base and PR target
The base is `hazzardrust-pilot` (7dcfb9a3 at the plan). `feat/fewest-user-steps` is cut from `design/fewest-user-steps`. When the base moves, `feat/fewest-user-steps` follows by a plain `git merge origin/hazzardrust-pilot`, never by rebasing a pushed branch. The feature PR targets `hazzardrust-pilot`, and its body says `Closes #267, closes #268, closes #269`. A slice is a pushed branch `slice/fewest-user-steps-s<n>` in the worktree `pilot-fewest-user-steps-s<n>`, made with `pilot worktrees add --run fewest-user-steps`. A fresh worktree has no node_modules, so run `npm ci --ignore-scripts` there before the first test.

## Remote
Remote: origin

## Gate
`pilot test` (`npm test`, `node scripts/gate.mjs`) runs past the 600 s tool timeout, so run it with `run_in_background`. `npm run test:changed` is the slice selection. A Rune slice also runs `cargo test --locked --manifest-path deck/rune/Cargo.toml`; cargo is at `~/.cargo/bin`. Never touch the user's deck on port 4321: a scratch deck uses a temp `PILOT_DECK_DIR` and its own port. Every deck file stays at most 800 lines (`deck/test/facades.test.mjs`).

## Known flaky tests
- The base is CI red at 7dcfb9a: `gate (ubuntu-latest)`. That failure is the base's, not a slice's; compare against it before calling a red yours.
- None else handed over for this run. Record any found, with evidence, as a friction row.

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
- A slice: `feat(fewest-user-steps): S<n> <title>`, the title lower-case first.
- A fix round: `fix(fewest-user-steps): <what>`.
- The feature PR: `feat(fewest-user-steps): walkthroughs scoped to what is reviewed, human steps short, current and checked`.
