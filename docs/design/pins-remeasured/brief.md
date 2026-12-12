# pins-remeasured brief

## Repository

C:\Users\jrylk\Projects\pilot (shared checkout is behind; never work in it)

## Base

feat/pins-remeasured, cut from hazzardrust-pilot (A1; `pilot base` named feat/handoff-trace, which holds none of the rushed commits). PR target: hazzardrust-pilot.

## Remote

Remote: origin

## Gate

`npm test` (`node scripts/gate.mjs`); a selection: `pilot test --since origin/feat/pins-remeasured`.

## Known flaky tests

- deck/test/classifier-log.test.mjs "under 50 ms" findCredential tests (S3 replaces them).
- Rust queue::a_failed_post_comes_back_through_settle on windows-latest ("pid … is not a scratch deck", teardown flake).
- Spawn/git ceilings drift 2-5 spawns run to run (S4 measures it).

## Commit trailer

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01NXgSFqquige3AMug6Bhovd

## PR footer

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NXgSFqquige3AMug6Bhovd

## Live root

C:\Users\jrylk\.claude\pilot\live untrusted

## PR titles

- Slice: `feat(pins-remeasured): S<n> <title>`, the title lower-case first.
- Fix round: `fix(pins-remeasured): <what>`.
- Feature: `feat(pins-remeasured): rushed pins of 12-05 re-measured`.
