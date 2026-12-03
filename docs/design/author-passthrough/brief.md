# Standing brief: author-passthrough

## Repository
`C:/Users/jrylk/Projects/pilot`. This is the shared checkout and is far behind; never work in it.

## Base and PR target
The base is `hazzardrust-pilot` (4cc0d234), as `pilot base` printed; `feat/author-passthrough` is cut from `design/author-passthrough`, which sits on it. When the base moves, `feat/author-passthrough` follows by a plain `git merge origin/hazzardrust-pilot`, never a rebase of a pushed branch. The feature PR targets `hazzardrust-pilot`. A slice is a pushed branch `slice/author-passthrough-s<n>` in worktree `pilot-author-passthrough-s<n>`, made with `pilot worktrees add --run author-passthrough`; run `npm ci` there before the first test.

## Remote
Remote: origin

## Gate
`npm test` (`node scripts/gate.mjs`), past the 600 s tool timeout: run it with `run_in_background`. `npm run test:changed` is the slice selection; `npm run test:quiet` the full gate with a quieter reporter. Run `node --test scripts/test/vocabulary-guard.test.mjs` on its own before pushing. Any `cargo test` of deck/rune sets `PILOT_DECK_DIR` to an empty temp dir and `PILOT_DECK_PORT=9`. A direct `node --test` of integrate or lineage tests needs `PILOT_BRANCH=pilot`. `three-lanes-wording` forbids the bare stage colours in co-pilot prose. Never touch the user's deck on port 4321: a scratch session uses a temp `PILOT_DECK_DIR` and its own port.

## Known flaky tests
- view-pool hung-worker (being fixed on `feat/view-pool-flake`).
- `hooks/test/inbox.test.js:1439` gate-wait on Windows.
- One rune-deck 5 s timeout test.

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
- A slice: `feat(author-passthrough): S<n> <title>`, the title lower-case first.
- A fix round: `fix(author-passthrough): <what>`.
- The feature PR: `feat(author-passthrough): deck calls stop voiding their neighbours' auto-mode review`.
