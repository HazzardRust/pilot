# Standing brief: bypass-opt-in

## Repository
`C:/Users/jrylk/Projects/pilot` (GitHub `HazzardRust/pilot`). The shared checkout is 152 commits behind; never work in it.

## Base and PR target
The base is `feat/handoff-trace` (cdd453aa), as `pilot base` printed: `base feat/handoff-trace cdd453aa (concluding itm_e70537879f73)`. `feat/bypass-opt-in` is cut from `design/bypass-opt-in`, which sits on that base. When the base moves, `feat/bypass-opt-in` follows with a plain `git merge origin/<base>`, never a rebase of a pushed branch. The feature PR targets the base. A slice is a pushed branch `slice/bypass-opt-in-s<n>` in worktree `pilot-bypass-opt-in-s<n>`, made with `pilot worktrees add --run bypass-opt-in`.

## Remote
Remote: origin

## Gate
- A fresh worktree needs `npm ci` before anything runs.
- `npm test` (`node scripts/gate.mjs`); one file: `node --test <file>`; slice selection: `npm run test:changed`. The repo has no lint script.
- Live verification: a scratch deck and a scratch session from the worktree's own `bin/pilot.mjs`, in scratch git repos, never the user's deck on 4321 and never `~/.claude/pilot`. A test redirects the home (`deck/testUtils.mjs`); `bypass.json` is written only under a temp home.
- The first bypassed interactive session shows Claude Code's one-time bypass warning; the user accepts it in the window.

## Known flaky tests
- `scripts/test/glossary.test.mjs:63` pins the glossary term count and is red at `feat/handoff-trace` 57d2de1 on all three OSes (the user chose to skip the fix, itm_96c3b30ba09c). This run adds no glossary term.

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
C:\Users\jrylk\.claude\pilot\live untrusted

## PR titles
- Slice: `feat(bypass-opt-in): S<n> <title>`, the title lower-case first.
- Fix round: `fix(bypass-opt-in): <what>`.
- Feature PR: `feat(bypass-opt-in): pilot start can launch with permissions bypassed, opted in per repository`.
