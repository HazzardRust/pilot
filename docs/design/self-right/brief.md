# self-right: implementer brief

## Repository

C:/Users/jrylk/Projects/pilot (never work in the shared checkout)

## Base

feat/self-right, cut from feat/deck-media (f5cccbc2) with hazzardrust-pilot (d7933afb) merged in. feat/deck-message-events (PR #280) landed on hazzardrust-pilot at d65a71a8 and is not merged in here yet: it conflicts in `deck/view/thread.mjs`, `deck/wait.mjs`, `deck/server-routes.mjs` and `GLOSSARY-LOG.md`. No slice starts until it is merged into feat/self-right: `pauseOf` and `hooks/lib/deck-events.js` come from it. PR target of the feature: hazzardrust-pilot.

## Remote

Remote: origin

## Gate command

`npm test` (runs `node scripts/gate.mjs`); `pilot test --since origin/hazzardrust-pilot` for the run's ledger. Rune slices also `cd deck/rune && cargo test`.

## Known flaky tests

- act_deck::alerts_land
- `deck/test/lander-idle.test.mjs:357`, under load only: it needs 2 polls inside 300 ms. Being fixed on itm_e14fa8db939d.

## Live checks

Scratch decks only (`pilot deck --scratch`), with `PILOT_SELF_RIGHT=1`, a store of their own and a throwaway repository. Never the deck at 4321. Never run `pilot deck --help`: it opens the user's deck.

## File limits

800 lines a file. `deck/server-routes.mjs`, `deck/items.mjs`, `deck/server-tools.mjs` and `deck/store-items.mjs` are within 5 of it: new code goes in new files.

## Commit trailer

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>

## PR footer

🤖 Generated with [Claude Code](https://claude.com/claude-code)

## Live root

C:\Users\jrylk\.claude\pilot\live untrusted

## PR titles

- Slice: `feat(self-right): S<n> <title>`, the title lower-case first.
- Fix round: `fix(self-right): <what>`
- Feature PR: `feat(self-right): small breaks fix themselves, and the short path ends`
