# installed-commit: implementer brief

## Repository

C:/Users/jrylk/Projects/pilot (the shared checkout; never work in it). A fresh worktree needs `npm ci` before any test.

## Base

feat/installed-commit

## PR target

hazzardrust-pilot, for the feature PR. A slice is a pushed branch integrated into feat/installed-commit, never a PR.

## Remote

Remote: origin

## Gate command

pilot test

## Known flaky tests

- Rust `act_deck::alerts_land` (passes on rerun).
- `deck/test/daemon-replace.test.mjs` "an older deck is asked once and replaced", under load.

## Commit trailer

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>

## PR footer

🤖 Generated with [Claude Code](https://claude.com/claude-code)

## Live root

C:\Users\jrylk\.claude\pilot\live untrusted

## PR titles

- Slice: `feat(installed-commit): S1 the version line names the commit`
- Slice: `feat(installed-commit): S2 the update says when newer code waits at the same version`
- Fix round: `fix(installed-commit): <what>`
- Feature: `feat(installed-commit): show the installed commit beside the version`
