# Standing brief: status-line-tabs

## Repository
`C:/Users/jrylk/Projects/pilot`. It is the shared checkout and sits on an old main; never work or read design there. A slice works in its own worktree, made with `pilot worktrees add --run status-line-tabs`. A fresh worktree has no node_modules, so run `npm ci` there before the first test.

## Base
`feat/status-line-tabs`, cut from `design/status-line-tabs` on `hazzardrust-pilot`.

## PR target
A slice is a pushed branch integrated into `feat/status-line-tabs`, never a PR. The feature PR targets `hazzardrust-pilot`.

## Remote
Remote: origin

## Gate command
`pilot test`

One full run at a time on this machine: ask before starting it, and run it in the background. Never touch the user's deck on port 4321; a test deck has its own `PILOT_DECK_DIR`, `PILOT_DECK_PORT` and `PILOT_USAGE_FILE`, and opens no window on the user's desktop. Every deck `.mjs` file stays at most 800 lines: `runs`, `server-tools`, `server-routes` and `store-runs` are at 799.

## Known flaky tests
Carried from the deck-media and idle-nag-wait briefs, not re-checked here:
- Rust `act_deck::alerts_land`: the scratch deck exits 1 at startup, and it passes on rerun.
- `deck/test/daemon-replace.test.mjs` 'an older deck is asked once and replaced', under load.
- `hooks/test/inbox.test.js` 'a question closed while the gate is waiting lets the turn end' on windows-latest.
- Prompt pins leave little headroom: a slice that edits an agent file budgets its words.

## Commit trailer
```
Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>
```

## PR footer
```
🤖 Generated with [Claude Code](https://claude.com/claude-code)
```

## Live root
```
C:\Users\jrylk\.claude\pilot\live untrusted
```

## PR titles
- `feat(status-line-tabs): S1 the command line prints the new line`
- `feat(status-line-tabs): S2 the web deck shows the same line`
- `feat(status-line-tabs): S3 rune shows the same line`
- `feat(status-line-tabs): S4 tabs carry the repository's name and no deck number`
- `feat(status-line-tabs): S5 replies fit the window in Rune`
- Fix round: `fix(status-line-tabs): <what>`
- Feature: `feat(status-line-tabs): status line and tab names`
