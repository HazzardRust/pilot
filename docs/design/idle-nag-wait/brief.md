# idle-nag-wait: implementer brief

## Repository

C:\Users\jrylk\Projects\pilot (the shared checkout; never work in it)

## Base

feat/idle-nag-wait (cut from `feat/handoff-trace` cdd453aa). Both slices start only after idle-nag-grant (`itm_231c0288e29a`) has landed and been merged into it.

## PR target

None for a slice: a slice is a pushed branch integrated into `feat/idle-nag-wait`. The feature PR targets `hazzardrust-pilot`.

## Remote

Remote: origin

## Gate command

pilot test

A bare `node --test` of deck or integrate tests fails without `PILOT_BRANCH`; use `pilot test`. A deck source file over 800 lines fails `facades.test.mjs`: `deck/server-wait.mjs` is at 799, `deck/server-routes.mjs` 776, `scripts/integrate.mjs` 785.

## Known flaky tests

- `deck/test/view-pool-failure.test.mjs` hung-worker test (audit F4, itm_0385640d8802): fixed by view-pool-flake, on the base (3f939557); report it if it recurs.
- The restockList bench bound under the full suite: blocking-bar S5 fixes it, not yet landed.
- The rune-deck test with a 5 s timeout.
- `hooks/test/inbox.test.js` 'a question closed while the gate is waiting lets the turn end' (windows-latest, green on rerun).
- Any `cargo test` of deck/rune sets PILOT_DECK_DIR to an empty temp dir and PILOT_DECK_PORT=9.
- A direct `node --test` of the integrate or lineage tests needs PILOT_BRANCH=pilot.
- The base is red on `scripts/test/glossary.test.mjs` "the repository's glossary is clean" (gh run 47482815472, all 3 OS): pre-existing, not this run's.

## Commit trailer

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01NXgSFs3ENpVy1JNrAn5rDc

## PR footer

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NXgSFs3ENpVy1JNrAn5rDc

## Live root

C:\Users\jrylk\.claude\pilot\live untrusted

## PR titles

- Slice: `feat(idle-nag-wait): S1 a running gate or CI wait keeps the idle nag quiet`
- Slice: `feat(idle-nag-wait): S2 the recount counts wait-citing answers from a start date`
- Fix round: `fix(idle-nag-wait): <what>`
- Feature: `feat(idle-nag-wait): idle nag skips CI and gate waits`
