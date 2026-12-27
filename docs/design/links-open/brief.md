# links-open: implementer brief

## Repository

C:/Users/jrylk/Projects/pilot (never work in the shared checkout)

## Base

feat/links-open, cut from hazzardrust-pilot (2517f2af). PR target of the feature: hazzardrust-pilot.

## Remote

Remote: origin

## Gate command

`npm test` (runs `node scripts/gate.mjs`); `pilot test --since origin/hazzardrust-pilot` for the run's ledger. A new worktree has no `node_modules`: run `npm ci` first. Never `pilot deck --help`: it opens the user's live deck.

## Known flaky tests

None confirmed. "a joined session is not joined twice" failed once on windows-latest at 2517f2af (run 51861272436); its cause is unknown.

## QA environment

A scratch deck in both the Rune window and a browser, never the user's deck on port 4321. No migrations.

## Commit trailer

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>

## PR footer

🤖 Generated with [Claude Code](https://claude.com/claude-code)

## Live root

C:\Users\jrylk\.claude\pilot\live untrusted

## PR titles

- Slice: `feat(links-open): S<n> <title>`, the title lower-case first.
- Fix round: `fix(links-open): <what>`
- Feature PR: `feat(links-open): links in messages open when pressed`
