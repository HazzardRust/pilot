# grilling-levels: implementer brief

## Repository

C:\Users\jrylk\Projects\pilot (the shared checkout; never work in it)

## Base

feat/grilling-levels (cut from `hazzardrust-pilot` at the design tip).

## PR target

None for a slice: a slice is a pushed branch integrated into `feat/grilling-levels`. The feature PR targets `hazzardrust-pilot`.

## Remote

Remote: origin

## Gate command

pilot test

## Hazards

- No test asserts a phrase in prose (ADR 0180); a lint carries `// lint: <rule>`.
- Never edit `skills/grilling/SKILL.md`: `scripts/test/pilot-agents.test.mjs:994` forbids `depth`, `forks`, `locked decision` there.
- `scripts/test/measure-prompt.test.mjs` pins the architect's own share at 11174.5 with headroom 0; only S2 raises it, by its added sentence.
- `feat/leaner-runs` also edits `agents/pilot-architect.md` and `README.md`: whichever lands second merges.
- No version bump: `feat/code-review-overhaul` S7 bumps it.
- Never check out, restore or write in a worktree the run did not create.

## Known flaky tests

- The run-look timer edge on Ubuntu CI (4999 ms vs 5000): base code, fixed on `feat/leaner-runs` S7, not yet landed.

## Commit trailer

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01NXgSFp79SgrLA8H63dAqCW

## PR footer

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NXgSFp79SgrLA8H63dAqCW

## Live root

C:\Users\jrylk\.claude\pilot\live untrusted

## PR titles

- Slice: `feat(grilling-levels): S1 the depth question offers Functionality and Technical + functionality`
- Slice: `feat(grilling-levels): S2 the architect posts only higher-level stashes at Functionality`
- Fix round: `fix(grilling-levels): <what>`
- Feature: `feat(grilling-levels): grill by kind of decision, Functionality or Technical + functionality`
