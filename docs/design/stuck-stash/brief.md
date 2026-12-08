# Standing brief: stuck-stash

## Repository
`C:/Users/jrylk/Projects/pilot`. It is the shared checkout and is far behind; never work in it.

## Base and PR target
The base is `hazzardrust-pilot` (eac5bfbf at the plan), not `feat/handoff-trace` as `pilot base` printed (A1). `feat/stuck-stash` is cut from `design/stuck-stash`. When the base moves, `feat/stuck-stash` follows by a plain `git merge origin/hazzardrust-pilot`, never by rebasing a pushed branch. The feature PR targets `hazzardrust-pilot`. A slice is a pushed branch `slice/stuck-stash-s<n>` in the worktree `pilot-stuck-stash-s<n>`, made with `pilot worktrees add --run stuck-stash`. A fresh worktree has no node_modules, so run `npm ci --ignore-scripts` there before the first test.

## Remote
Remote: origin

## Gate
`pilot test` (`npm test`, `node scripts/gate.mjs`) runs past the 600 s tool timeout, so run it with `run_in_background`. `npm run test:changed` is the slice selection. `deck/store-items.mjs` and `deck/server-wait.mjs` stand at 799 lines against the 800 bar of `deck/test/facades.test.mjs`. Never touch the user's deck on port 4321: a scratch deck uses a temp `PILOT_DECK_DIR` and its own port.

## Known flaky tests
- `evidence-mutation` times out in the full gate and passes alone.
- Rust `queue::a_failed_post_comes_back_through_settle` on windows-latest.
- The `deck_post gate2` test fails when run alone under `node --test` without a pilot branch or gh auth, and passes under `pilot test`.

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
- A slice: `feat(stuck-stash): S<n> <title>`, the title lower-case first.
- A fix round: `fix(stuck-stash): <what>`.
- The feature PR: `feat(stuck-stash): a stuck ticket stashes, its threads stay open and on home`.
