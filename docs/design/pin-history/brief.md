# Standing brief: pin-history

## Repository
`C:/Users/jrylk/Projects/pilot` (shared checkout, never work in it).

## Base and PR target
Base `feat/pin-history`, cut from `origin/hazzardrust-pilot`; the feature PR targets `hazzardrust-pilot`. Slice branch `feat/pin-history-s1`.

## Remote
Remote: origin

## Gate
`npm test` (`node scripts/gate.mjs`); `node scripts/measure-prompt.mjs`. Small-diff limit: the slice is mostly deletions; stop and ask past 250 added lines.

## Known flaky tests
- The view-pool hung-worker test (itm_0385640d8802).
- One rune-deck 5 s timeout test.
- Any `cargo test` of deck/rune sets `PILOT_DECK_DIR` to an empty temp dir and `PILOT_DECK_PORT=9`.

## Commit trailer
```
Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01NXgSFruvq9XekXYorRZrAj
```

## PR footer
```
🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NXgSFruvq9XekXYorRZrAj
```

## Live root
C:\Users\jrylk\.claude\pilot\live untrusted

## PR titles
- Slice: `feat(pin-history): S1 the pins carry one number and cite the frozen history`
- Fix round: `fix(pin-history): <what>`
- Feature: `feat(pin-history): prompt pins without their dated history`
