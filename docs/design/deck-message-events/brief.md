# deck-message-events: implementer brief

## Repository

C:/Users/jrylk/Projects/pilot

## Base

feat/deck-message-events, cut from hazzardrust-pilot (db4ac414). Slices branch from it and integrate into it.

## PR target

hazzardrust-pilot (the feature PR, opened by the deck as a draft when the gate1 lands).

## Remote

Remote: origin

## Gate command

`pilot test` (runs `node scripts/gate.mjs`; `npm test` is the same). A fresh worktree has no `node_modules`: ask `main` to run `npm ci` there before the first gate.

## Known flaky tests

None known.

## Live deck

Never restart the live deck: an analyst is measuring its lag. Live checks run on a scratch deck started from the slice or feature branch.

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

- Slice: `feat(deck-message-events): S<n> <title>`, the title lower-case first.
- Fix round: `fix(deck-message-events): <what>`
- Feature PR: `feat(deck-message-events): deck messages say what happened`
