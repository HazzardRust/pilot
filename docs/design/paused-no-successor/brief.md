# paused-no-successor: implementer brief

## Repository

C:\Users\jrylk\Projects\pilot (the shared checkout; never work in it)

## Base

feat/paused-no-successor (cut from `hazzardrust-pilot` e43b9d72 via design/paused-no-successor).

## PR target

None for a slice: a slice is a pushed branch integrated into `feat/paused-no-successor`. The feature PR targets `hazzardrust-pilot`.

## Remote

Remote: origin

## Gate command

pilot test

A deck source file over 800 lines fails `facades.test.mjs`: `deck/items.mjs` is at 799, so S1 adds nothing there.

## Known flaky tests

- run-look timer edge on Ubuntu (4999 ms vs 5000): fixed in leaner-runs S7, not yet on the pilot branch.

## Overlap

- long-wait-cache (PR #262, signed, not built) edits `agents/` files, not `agents/pilot.md` per its Gate 1; S2 edits `agents/pilot.md:135`. Re-read line 135 on the current base before editing it.
- gate-tooling (#257), leaner-runs (#259), code-review-overhaul (#261): none touch S1's or S2's files (checked 2026-12-13).

## Commit trailer

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01NXgSFp79SgrLA8H63dAqCW

## PR footer

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NXgSFp79SgrLA8H63dAqCW

## Live root

C:\Users\jrylk\.claude\pilot\live untrusted

## PR titles

- Slice: `feat(paused-no-successor): S1 a blocked released ticket gets no successor ask`
- Slice: `feat(paused-no-successor): S2 the pilot's paused rule stops at a blocked release`
- Fix round: `fix(paused-no-successor): <what>`
- Feature: `feat(paused-no-successor): no successor ask for a ticket a blocking question holds`
