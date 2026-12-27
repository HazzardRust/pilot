# deck-never-blocks: implementer brief

## Repository

C:/Users/jrylk/Projects/pilot (never work in the shared checkout)

## Base

feat/deck-never-blocks, cut from feat/edge-cases-in-plans (7f65464f). PR target of the feature: hazzardrust-pilot.

## Remote

Remote: origin

## Gate command

`npm test` (runs `node scripts/gate.mjs`); `pilot test --since origin/feat/edge-cases-in-plans` for the run's ledger. Check slice files with this tree's `scripts/check-slices.mjs`, not the installed copy.

## Known flaky tests

act_deck::alerts_land

## Running a deck

Never run `pilot deck --help`: it opens the user's real deck. Use `--scratch` decks, on a copy of the store only. Never the live deck on port 4321. No scratch deck may start a real lander or land on a real remote.

## Line bars

800 lines a file. Now: `deck/server-routes.mjs` 795, `deck/server-tools.mjs` 797, `deck/server-wait.mjs` 799, `deck/runs.mjs` 799, `deck/store-items.mjs` 792.

## Commit trailer

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>

## PR footer

🤖 Generated with [Claude Code](https://claude.com/claude-code)

## Live root

C:\Users\jrylk\.claude\pilot\live untrusted

## PR titles

- Slice: `feat(deck-never-blocks): S<n> <title>`, the title lower-case first.
- Fix round: `fix(deck-never-blocks): <what>`
- Feature PR: `feat(deck-never-blocks): nothing blocks the deck`
