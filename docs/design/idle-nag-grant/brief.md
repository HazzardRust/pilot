# idle-nag-grant: implementer brief

## Repository

C:\Users\jrylk\Projects\pilot (the shared checkout; never work in it)

## Base

feat/idle-nag-grant

## PR target

None for a slice: a slice is a pushed branch integrated into `feat/idle-nag-grant`. The feature PR targets `hazzardrust-pilot`.

## Remote

Remote: origin

## Gate command

npm test

## Known flaky tests

- `deck/test/view-pool-failure.test.mjs` hung-worker test (audit F4, itm_0385640d8802): fixed by view-pool-flake, on the base (3f939557); report it if it recurs.
- The restockList bench bound under the full suite: blocking-bar S5 fixes it, not yet landed.
- The rune-deck test with a 5 s timeout.
- `hooks/test/inbox.test.js` 'a question closed while the gate is waiting lets the turn end' (windows-latest, green on rerun).
- Any `cargo test` of deck/rune sets PILOT_DECK_DIR to an empty temp dir and PILOT_DECK_PORT=9.
- A direct `node --test` of the integrate or lineage tests needs PILOT_BRANCH=pilot.

## Commit trailer

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01NXgSFs3ENpVy1JNrAn5rDc

## PR footer

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NXgSFs3ENpVy1JNrAn5rDc

## Live root

C:\Users\jrylk\.claude\pilot\live untrusted

## PR titles

- Slice: `feat(idle-nag-grant): S1 a grant starts the idle clock and the nag stamps its time`
- Fix round: `fix(idle-nag-grant): <what>`
- Feature: `feat(idle-nag-grant): no idle nag at the moment of a co-pilot grant`
