# gate-tooling: implementer brief

## Repository

C:\Users\jrylk\Projects\pilot (the shared checkout, on main and far behind; never work in it)

## Base

feat/gate-tooling (cut from `hazzardrust-pilot` at the design tip).

## PR target

None for a slice: a slice is a pushed branch integrated into `feat/gate-tooling`. The feature PR targets `hazzardrust-pilot`.

## Remote

Remote: origin

## Gate command

pilot test

A bare `node --test` of integrate tests needs `PILOT_BRANCH=pilot`; use `pilot test`. `scripts/test/line-bar.test.mjs` fails a top-level `scripts/*.mjs` over 800 lines: `scripts/integrate.mjs` is at 787. Tests that add spawns may need `SPAWN_CEILING`/`GIT_CEILING` in `scripts/gate.mjs` re-pinned (its dated-comment rule); only S1-S4 touch those lines.

## Hazards

- `node bin/pilot.mjs deck --help` starts a deck instead of printing help: never run it.
- Never check out, restore or write in a worktree the run did not create.
- `feat/land-pulls-main` also edits `scripts/gate.mjs` ceilings: whichever lands second re-pins.

## Known flaky tests

None recorded this session; report any you find.

## Commit trailer

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01NXgSFp79SgrLA8H63dAqCW

## PR footer

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NXgSFp79SgrLA8H63dAqCW

## Live root

C:\Users\jrylk\.claude\pilot\live untrusted

## PR titles

- Slice: `feat(gate-tooling): S1 a vitest-style test proves a fix under the configured runner`
- Slice: `feat(gate-tooling): S2 a fix that edits its failing test lands with a review naming it`
- Slice: `feat(gate-tooling): S3 a ceiling red or a CI-only red takes its fix`
- Slice: `feat(gate-tooling): S4 refusals name what is accepted; a conflict names its files`
- Slice: `feat(gate-tooling): S5 CI reports a retired word before the suite runs`
- Slice: `feat(gate-tooling): S6 pilot checks --leg answers where no such job runs`
- Fix round: `fix(gate-tooling): <what>`
- Feature: `feat(gate-tooling): fixes proved on the repository's own runner, word guard first in CI`
