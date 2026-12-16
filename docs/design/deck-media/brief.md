# Standing brief: deck-media

## Repository
`C:/Users/jrylk/Projects/pilot`. It is the shared checkout and sits 600+ commits behind; never work or read design there.

## Base and PR target
The base is `hazzardrust-pilot` (f172b705 at the plan), as `pilot base` printed. Its "CI red" note is a cancelled push run; the PR run on that sha is green. `feat/deck-media` is cut from `design/deck-media`. When the base moves, `feat/deck-media` follows by a plain `git merge origin/hazzardrust-pilot`, never by rebasing a pushed branch. The feature PR targets the base the run record holds. A slice is a pushed branch `slice/deck-media-s<n>` in the worktree `pilot-deck-media-s<n>`, made with `pilot worktrees add --run deck-media`. A fresh worktree has no node_modules, so run `npm ci` there before the first test.

## Remote
Remote: origin

## Gate
`pilot test` (`npm test`, `node scripts/gate.mjs`) runs past the 600 s tool timeout, so run it with `run_in_background`. `npm run test:changed` is the slice selection. Rune slices also run `cargo build --release` and `cargo test` in `deck/rune`. Never touch the user's deck on port 4321: a scratch deck uses a temp `PILOT_DECK_DIR` and its own port. Every deck `.mjs` file stays at most 800 lines (`deck/test/facades.test.mjs`). `server-wait.mjs` is at 799, `server-tools.mjs` 796, `server-routes.mjs` 795, `store-items.mjs` 792: add only the call lines a slice file names.

## Known flaky tests
- Rust `act_deck::alerts_land`: the scratch deck exits 1 at startup, and it passes on rerun.
- `deck/test/daemon-replace.test.mjs` 'an older deck is asked once and replaced', under load.
- `pilot checks` reports a cancelled CI run as red.
- Prompt pins leave little headroom: a slice that edits an agent file must budget words. QA's pin is `scripts/test/qa-preview.test.mjs:52`; measure it, since ADR 0251's history is stale.
- Record any other flaky test, with evidence, as a friction row.

## Commit trailer
```
Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01NXgSFp79SgrLA8H63dAqCW
```

## PR footer
```
🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NXgSFp79SgrLA8H63dAqCW
```

## Live root
```
C:\Users\jrylk\.claude\pilot\live untrusted
```

## PR titles
- A slice: `feat(deck-media): S<n> <title>`, the title lower-case first.
- A fix round: `fix(deck-media): <what>`.
- The feature PR: `feat(deck-media): drop files into threads, see images, play audio and video, with limits and cleanup that scale`.
