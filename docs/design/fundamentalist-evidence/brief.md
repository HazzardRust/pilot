# fundamentalist-evidence: implementer brief

## Repository
C:\Users\jrylk\Projects\pilot (GitHub HazzardRust/pilot). Never work in the shared checkout.

## Base
feat/fundamentalist-evidence, cut from hazzardrust-pilot.

## PR target
hazzardrust-pilot (the feature PR); slices integrate into feat/fundamentalist-evidence, never a PR.

## Remote
Remote: origin

## Gate command
npm test

## Known flaky tests
- Timing bounds under load: `findCredential under 50 ms` and other 50 ms bounds in deck tests, red while another gate or cargo build runs (idle-listen, portable-store friction). Re-run alone before calling it a failure.
- rune `cargo test` LNK1104 when concurrent gates share %LOCALAPPDATA%/pilot/rune-target (no-main-cut, stay-awake friction).
- Base CI at 3719a96 is green (gate run 46825322046, all three OSes); the red `pilot base` reports is a cancelled duplicate run (46825321891). No pre-existing failure.

## Commit trailer
Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01NXgSFruvq9XekXYorRZrAj

## PR footer
🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NXgSFruvq9XekXYorRZrAj

## Live root
C:\Users\jrylk\.claude\pilot\live untrusted

## PR titles
- Slice: `feat(fundamentalist-evidence): S<n> <title>`, the title lower-case first
- Fix round: `fix(fundamentalist-evidence): <what>`
- Feature: `feat(fundamentalist-evidence): the fundamentalist's evidence runs and its work is recorded`

## Verify against this worktree, not the install
`pilot evidence` must be exercised as `node bin/pilot.mjs evidence …` from the slice worktree: the installed `pilot` runs the installed plugin (no-main-cut friction).

## Overlap
itm_11868dab18f7 (feat/api-design-skill, PR #185) owns `agents/pilot-fundamentalist.md` outside `## The evidence pass` and Report item 3, and `README.md`. Touch nothing else in that file.
