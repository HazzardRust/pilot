# deck-ui-keyboard-speed brief

## Repository

C:/Users/jrylk/Projects/pilot (`HazzardRust/pilot`). Never work in the shared checkout. Read source in your worktree, not the installed plugin cache.

## Base

`feat/deck-ui-keyboard-speed`, cut from `hazzardrust-pilot` at the design tip (`pilot base`: `base hazzardrust-pilot be3c77e9`). PR target: `hazzardrust-pilot`.

## Remote

Remote: origin

## Gate

`npm run test:quiet` (5679 pass, 0 fail at be3c77e), plus each slice's own verification line. A Rune slice also runs `cargo build --release` and `cargo test` in `deck/rune`. Never stop, restart or write to the user's deck on 127.0.0.1:4321: use a scratch deck (`PILOT_DECK_DIR`, `PILOT_DECK_PORT`, `PILOT_DECK_NO_OPEN=1`) on a copy of the store.

## Known flaky

- None known.
- Deck files are capped at 800 lines (`deck/test/facades.test.mjs`): `store-runs.mjs`, `server-wait.mjs` and `server-routes.mjs` are at 799.
- Another run (feat/release-on-version-bump) owns `.github/workflows/rune-release.yml`, `scripts/rune-pin.mjs` and its test, `docs/OPERATING.md` and ADR 0235. Do not touch them.

## Commit trailer

```
Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01NXgSFq1Rge2yhXPLiMQrLL
```

## PR footer

```
🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NXgSFq1Rge2yhXPLiMQrLL
```

## Live root

C:\Users\jrylk\.claude\pilot\live untrusted

## PR titles

- Slice: `feat(deck-ui-keyboard-speed): S<n> <title>`, the title lower-case first.
- Fix round: `fix(deck-ui-keyboard-speed): <what>`
- Feature: `feat(deck-ui-keyboard-speed): Enter presses, long lines end in "…", the deck answers fast, reports clear in one press`
