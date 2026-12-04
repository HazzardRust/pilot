# view-pool-flake: implementer brief

## Repository

C:\Users\jrylk\Projects\pilot (the shared checkout is behind; never work in it)

## Base

feat/view-pool-flake

## PR target

None for a slice: a slice is a pushed branch integrated into `feat/view-pool-flake`. The feature PR targets `hazzardrust-pilot`.

## Remote

Remote: origin

## Gate command

npm test

## Known flaky tests

- `deck/test/view-pool-failure.test.mjs` 'a hung worker is cut off at the timeout' (this run's subject).
- The rune-deck test with a 5 s timeout.
- `hooks/test/inbox.test.js` 'a question closed while the gate is waiting lets the turn end' (windows-latest, 6.3 s, green on rerun).
- Any `cargo test` of deck/rune sets PILOT_DECK_DIR to an empty temp dir and PILOT_DECK_PORT=9.
- A direct `node --test` of the integrate or lineage tests needs PILOT_BRANCH=pilot.

## Commit trailer

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01NXgSFruvq9XekXYorRZrAj

## PR footer

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NXgSFruvq9XekXYorRZrAj

## Live root

C:\Users\jrylk\.claude\pilot\live untrusted

## PR titles

- Slice: `feat(view-pool-flake): S1 the hung-worker test holds under load`
- Fix round: `fix(view-pool-flake): <what>`
- Feature: `feat(view-pool-flake): the hung-worker test stops failing under a loaded suite`
