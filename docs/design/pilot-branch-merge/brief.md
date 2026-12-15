# pilot-branch-merge: implementer brief

## Repository

C:\Users\jrylk\Projects\pilot (the shared checkout; never work in it)

## Base

feat/pilot-branch-merge (cut from `hazzardrust-pilot`). A fresh worktree has no node_modules: `npm ci` before any test.

## PR target

None for a slice: a slice is a pushed branch integrated into `feat/pilot-branch-merge`. The feature PR targets `hazzardrust-pilot`.

## Remote

Remote: origin

## Gate command

pilot test

Full gate 12–16 min. Spawn ceilings are pinned in scripts/gate.mjs and re-pinned from four readings when a slice adds spawns (S1 adds none).

## Known flaky tests

- scripts/test/evidence-mutation.test.mjs "the cap holds" (times out at 60 s under full-suite load; failed three landings).
- Rust `act_deck::add_and_remove_deck_land` (failed once in the full suite).
- handoff-lineage-remote.test.mjs fails 2 standalone without gh auth.

## Commit trailer

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01NXgSFoksYpz2KnBjTkiWkn

## PR footer

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NXgSFoksYpz2KnBjTkiWkn

## Live root

C:\Users\jrylk\.claude\pilot\live untrusted

## PR titles

- Slice: `feat(pilot-branch-merge): S1 the pilot hands out-of-run work to the user's merge`
- Fix round: `fix(pilot-branch-merge): <what>`
- Feature: `feat(pilot-branch-merge): out-of-run work lands on the pilot branch by the user's merge`
