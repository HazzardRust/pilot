# deck-view-worker brief

## Repository

C:/Users/jrylk/Projects/pilot (`HazzardRust/pilot`). Never work in the shared checkout. Read source in your worktree, not the installed plugin cache.

## Base

`feat/deck-view-worker`, cut from the design tip of `design/deck-view-worker`, itself cut from `origin/feat/deck-ui-keyboard-speed` at 029dbeff (the Deck UI run, itm_5af1c841b6bc, not yet landed; its store snapshot is what this run builds on). PR target: `feat/deck-ui-keyboard-speed` (the run record's base). `pilot base` printed: `base hazzardrust-pilot 7906c32b (CI red at 7906c32: gate on ubuntu, macos, windows)`. Nothing is built until the Deck UI run lands.

## Remote

Remote: origin

## Gate

`npm run test:quiet`, plus each slice's own verification line. Never stop, restart or write to the user's deck on 127.0.0.1:4321: use a scratch deck (`PILOT_DECK_DIR`, `PILOT_DECK_PORT`, `PILOT_DECK_NO_OPEN=1`) on a copy of the store.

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

- Slice: `feat(deck-view-worker): S<n> <title>`, the title lower-case first.
- Fix round: `fix(deck-view-worker): <what>`
- Feature: `feat(deck-view-worker): the deck builds its view in a worker, so a ping answers while views build`
