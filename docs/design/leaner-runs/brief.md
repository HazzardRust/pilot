# leaner-runs: implementer brief

## Repository

C:\Users\jrylk\Projects\pilot (the shared checkout, on main and far behind; never work in it)

## Base

feat/leaner-runs (cut from `hazzardrust-pilot` at the design tip).

## PR target

None for a slice: a slice is a pushed branch integrated into `feat/leaner-runs`. The feature PR targets `hazzardrust-pilot`.

## Remote

Remote: origin

## Gate command

pilot test

## Hazards

- `node bin/pilot.mjs deck --help` starts a deck instead of printing help: never run it.
- Never check out, restore or write in a worktree the run did not create.
- `pilot worktrees add` can leave a tree untagged when another session adds one at the same moment: check its `tagged` line.
- `node scripts/vocabulary.mjs check` refuses untracked paths: stage first.
- No test reads the real home: every `pluginReport`/`usedHere` call in a test passes a scratch `home` and `repo`. No test starts `claude`.
- Transcripts under `~/.claude/projects` hold secrets: never print or commit their text, names only.
- `feat/gate-tooling` S4 also edits `agents/pilot-implementer.md`: whichever lands second rebases.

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

- Slice: `feat(leaner-runs): S1 pilot plugins shows what loads here and why`
- Slice: `feat(leaner-runs): S2 each plugin shows its evidence here`
- Slice: `feat(leaner-runs): S3 planning posts one plugin proposal`
- Slice: `feat(leaner-runs): S4 idle waits check in every 2.5 minutes`
- Slice: `feat(leaner-runs): S5 a security-only slice runs on Sonnet`
- Slice: `feat(leaner-runs): S6 plans cite probes and design the mechanism`
- Fix round: `fix(leaner-runs): <what>`
- Feature: `feat(leaner-runs): plugins declared per repository, Sonnet on security-only slices, 2.5-minute waits, probed live facts`
