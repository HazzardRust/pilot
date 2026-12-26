# Standing brief: paste-files

## Repository
`C:/Users/jrylk/Projects/pilot`. The shared checkout sits on an old main; never work or read design there. A slice works in its own worktree, made with `pilot worktrees add --run paste-files`. Run `npm ci` there before the first test.

## Base
`feat/paste-files`, cut from `design/paste-files` on `hazzardrust-pilot`.

## PR target
A slice is a pushed branch integrated into `feat/paste-files`, never a PR. The feature PR targets `hazzardrust-pilot`.

## Remote
Remote: origin

## Gate command
`pilot test`

The computer is shared and often at full load: one full run at a time, in the background, and ask before starting it. Never touch the user's deck on port 4321; a test deck has its own `PILOT_DECK_DIR` and `PILOT_DECK_PORT`. A live paste replaces what the user had copied: say so before it, and do it once. Every deck `.mjs` file stays at most 800 lines.

## Known flaky tests
None handed to this run. Rerun a red test alone before calling it flaky, and report it.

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
- `feat(paste-files): S1 ctrl+V attaches in the web reply boxes`
- `feat(paste-files): S2 the deck takes any format and only ever hands it back`
- `feat(paste-files): S3 ctrl+V attaches in Rune's reply box and chat`
- `feat(paste-files): S4 rune shows and downloads the new formats`
- Fix round: `fix(paste-files): <what>`
- Feature: `feat(paste-files): paste files, and any file format`
