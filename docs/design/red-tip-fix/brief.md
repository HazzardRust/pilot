# Standing brief: red-tip-fix

## Repository
`C:/Users/jrylk/Projects/pilot`. This is the shared checkout; never work in it.

## Base and PR target
The base is `feat/press-read-once` (6bdcf755), as `pilot base` printed; `feat/red-tip-fix` is cut from `design/red-tip-fix`, which sits on it. press-read-once's gate2 is signed and its landing queued: once it lands on `hazzardrust-pilot`, `feat/red-tip-fix` follows by a plain `git merge origin/hazzardrust-pilot` (`pilot integrate --dir <feat>` with no branch takes it), never a rebase of a pushed branch. The feature PR targets the run record's base, `hazzardrust-pilot` once the chain ends. A slice is a pushed branch `slice/red-tip-fix-s<n>` in worktree `pilot-red-tip-fix-s<n>`; run `npm ci` there before the first test (fresh worktrees have no node_modules).

## Remote
Remote: origin

## Gate
`npm test` (`node scripts/gate.mjs`), about 12 minutes, past the 600 s tool timeout: run it with `run_in_background`. `npm run test:quiet` is the same gate with a quieter reporter. `scripts/integrate.mjs` is 767 lines: S1 adds at most 30 (L10). Four deck store/route files sit at the 800-line facade bar (`deck/test/facades.test.mjs`); S2 adds one line to `deck/server-tools.mjs` (724). Slice diff limit: 400 changed lines. Slice test selection can defer the vocabulary guard on argv length: run `node --test scripts/test/vocabulary-guard.test.mjs` on its own before pushing.

## Known flaky tests
- `deck/test/view-pool-failure.test.mjs:53`: a 200 ms timeout; passed one run and failed the next in today's audit.
- run-look "a 6 s deck still says why": 4999 ms against a 5000 ms floor on ubuntu; fixed on `feat/rune-polish`, not yet landed.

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
```
C:\Users\jrylk\.claude\pilot\live untrusted
```

## PR titles
- A slice: `feat(red-tip-fix): S<n> <title>`, the title lower-case first.
- A fix round: `fix(red-tip-fix): <what>`.
- The feature PR: `feat(red-tip-fix): a red feature tip can take its own fix`.
