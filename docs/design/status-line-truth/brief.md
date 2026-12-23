# Standing brief: status-line-truth

## Repository
`C:/Users/jrylk/Projects/pilot`. It is the shared checkout; never work or read design there.

## Base and PR target
The base is `hazzardrust-pilot` (db4ac414 at the plan), as `pilot base` printed. `feat/status-line-truth` is cut from `design/status-line-truth`. When the base moves, `feat/status-line-truth` follows by a plain `git merge origin/hazzardrust-pilot`, never by rebasing a pushed branch. deck-media (`feat/deck-media`) and archive-speed (`feat/archive-speed`) land first; they own `deck/server-routes.mjs`, `deck/ui/js/live.mjs`, `deck/ui/deck.css` and `deck/ui/js/time.mjs`, which this run does not edit: merge the base before each slice. A slice is a pushed branch `slice/status-line-truth-s<n>` in the worktree `pilot-status-line-truth-s<n>`, made with `pilot worktrees add --run status-line-truth`. A fresh worktree has no node_modules, so run `npm ci` there before the first test.

## Remote
Remote: origin

## Gate
`pilot test` (`npm test`, `node scripts/gate.mjs`) runs past the 600 s tool timeout, so run it with `run_in_background`. `npm run test:changed` is the slice selection. S4 also runs `cargo build --release` and `cargo test` in `deck/rune`. Never touch the user's deck on port 4321 or the real `~/.claude/context-usage-state.json`: a scratch deck uses a temp `PILOT_DECK_DIR` and its own port, and every usage check points `PILOT_USAGE_FILE` at a copy. Every hook and deck file stays at most 800 lines (`scripts/test/line-bar.test.mjs`, `deck/test/facades.test.mjs`); `hooks/context-size-guard.js` and `deck/store-runs.mjs` are at 799 and `deck/server-routes.mjs` at 795.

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
- Slice: `feat(status-line-truth): S<n> <title>`, the title lower-case first.
- Fix round: `fix(status-line-truth): <what>`.
- Feature: `feat(status-line-truth): status line truth: per-session context, no expired limits`.
