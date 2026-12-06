# Standing brief: statusline-tokens

## Repository
`C:/Users/jrylk/Projects/pilot`. It is the shared checkout and is far behind; never work in it.

## Base and PR target
The base is `feat/handoff-trace` (cdd453aa at the plan), as `pilot base` printed. `design/statusline-tokens` also merges `origin/hazzardrust-pilot` (ae8eb37c) so it carries #221 (7c05110c), per A1. `feat/statusline-tokens` is cut from `design/statusline-tokens`. When the base moves, `feat/statusline-tokens` follows by a plain `git merge origin/feat/handoff-trace`, never by rebasing a pushed branch. The feature PR targets `feat/handoff-trace`. A slice is a pushed branch `slice/statusline-tokens-s<n>` in the worktree `pilot-statusline-tokens-s<n>`, made with `pilot worktrees add --run statusline-tokens`. A fresh worktree has no node_modules, so run `npm ci --ignore-scripts` there before the first test.

## Remote
Remote: origin

## Gate
`pilot test` (`npm test`, `node scripts/gate.mjs`) runs past the 600 s tool timeout, so run it with `run_in_background`. `npm run test:changed` is the slice selection. Judge `land-pin.test.mjs` under `pilot test`, not bare `node --test` (it reads 30 git spawns against a bar of 27 there). Base red: `scripts/test/glossary.test.mjs:63` pins 115 glossary terms against 119. That is the base's CI red (run 47482815472) and is not this run's to fix. Never touch the user's deck on port 4321: a scratch deck uses a temp `PILOT_DECK_DIR` and its own port.

## Known flaky tests
- `evidence-mutation` times out in the full gate and passes alone.
- Rust `queue::a_failed_post_comes_back_through_settle` on windows-latest.

## Known failures
- Base red inherited: `scripts/test/glossary.test.mjs:63`, 119 vs pinned 115, from `feat/handoff-trace`; not this run's. The design gate (`pilot test --since origin/feat/handoff-trace`) read 6066 pass, 1 fail, that test alone.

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
- A slice: `feat(statusline-tokens): S<n> <title>`, the title lower-case first.
- A fix round: `fix(statusline-tokens): <what>`.
- The feature PR: `feat(statusline-tokens): the status line shows context as a token count`.
