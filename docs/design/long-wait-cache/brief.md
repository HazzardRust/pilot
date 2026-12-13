# long-wait-cache: implementer brief

## Repository

C:\Users\jrylk\Projects\pilot (the shared checkout; never work in it). GitHub HazzardRust/pilot.

## Base

feat/long-wait-cache (cut from `hazzardrust-pilot` e43b9d72 via `design/long-wait-cache`).

## PR target

None for a slice: a slice is a pushed branch integrated into `feat/long-wait-cache`. The feature PR targets `hazzardrust-pilot`.

## Remote

Remote: origin

## Gate command

pilot test

A bare `node --test` of deck or integrate tests fails without `PILOT_BRANCH`; use `pilot test`, or `node --test <file>` for one script test.

## Known flaky tests

- `deck/test/run-look.test.mjs:522` "a 6 s deck still says why": red on ubuntu at a 4999 ms timer edge (leaner-runs S7 fixes it).
- A direct `node --test` of the integrate or lineage tests needs PILOT_BRANCH=pilot.

## Commit trailer

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01NXgSFp79SgrLA8H63dAqCW

## PR footer

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NXgSFp79SgrLA8H63dAqCW

## Live root

C:\Users\jrylk\.claude\pilot\live untrusted

## PR titles

- Slice: `feat(long-wait-cache): S1 the long waiters ask for the 1-hour cache`
- Slice: `feat(long-wait-cache): S2 one command re-runs the cache sum`
- Fix round: `fix(long-wait-cache): <what>`
- Feature: `feat(long-wait-cache): crew agents that wait long get a 1-hour prompt cache`
