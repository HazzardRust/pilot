# Standing brief: archive-speed

## Repository
`C:/Users/jrylk/Projects/pilot`. It is the shared checkout; never work or read design there.

## Base and PR target
The base is `hazzardrust-pilot` (db4ac414 at the plan), as `pilot base` printed. `feat/archive-speed` is cut from `design/archive-speed`. When the base moves, `feat/archive-speed` follows by a plain `git merge origin/hazzardrust-pilot`, never by rebasing a pushed branch. deck-media (`feat/deck-media`) lands first and touches `deck/ui/js/live.mjs`, `regions/queue.rs`, `regions/thread.rs`, `client.rs` and `server-routes.mjs`: merge the base before each slice. A slice is a pushed branch `slice/archive-speed-s<n>` in the worktree `pilot-archive-speed-s<n>`, made with `pilot worktrees add --run archive-speed`. A fresh worktree has no node_modules, so run `npm ci` there before the first test.

## Remote
Remote: origin

## Gate
`pilot test` (`npm test`, `node scripts/gate.mjs`) runs past the 600 s tool timeout, so run it with `run_in_background`. `npm run test:changed` is the slice selection. Rune slices also run `cargo build --release` and `cargo test` in `deck/rune`. Never touch the user's deck on port 4321: a scratch deck uses a temp `PILOT_DECK_DIR` (a copy of `~/.claude/pilot` for live checks) and its own port. Every deck `.mjs` file stays at most 800 lines (`deck/test/facades.test.mjs`); `server-wait.mjs` is at 799 and `server-routes.mjs` 795 before deck-media: this run adds no line to either.

## Known flaky tests
- Rust `act_deck::alerts_land`: the scratch deck exits 1 at startup, and it passes on rerun.
- `deck/test/daemon-replace.test.mjs` 'an older deck is asked once and replaced', under load.
- `pilot checks` reports a cancelled CI run as red.
- Prompt pins leave little headroom: a slice that edits an agent file must budget words. QA's pin is `scripts/test/qa-preview.test.mjs:52`; measure it, since ADR 0251's history is stale.
- Record any other flaky test, with evidence, as a friction row.

## Commit trailer
```
Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01NXgSFotzT2F6HaadkkefiF
```

## PR footer
```
🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NXgSFotzT2F6HaadkkefiF
```

## Live root
C:\Users\jrylk\.claude\pilot\live untrusted

## PR titles
- Slice: `feat(archive-speed): S<n> <title>`, the title lower-case first.
- Fix round: `fix(archive-speed): <what>`.
- Feature: `feat(archive-speed): archive speed and stale thread head in Rune`.
