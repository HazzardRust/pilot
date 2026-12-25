# explorer-any-command: implementer brief

## Repository

C:/Users/jrylk/Projects/pilot (never work in the shared checkout; it is far behind)

## Base

feat/explorer-any-command. PR target of the feature: hazzardrust-pilot.

## Remote

Remote: origin

## Gate command

`npm test` (runs `node scripts/gate.mjs`); `pilot test --since origin/<base>` for the run's ledger.

## Known flaky tests

act_deck::alerts_land. Three archive tests fail at UTC+11 on a base without PR #285.

## Decks

Never run `pilot deck --help`: it opens the user's real deck. Use `--scratch` decks only, never the live one on 4321.

## Commit trailer

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>

## PR footer

🤖 Generated with [Claude Code](https://claude.com/claude-code)

## Live root

C:\Users\jrylk\.claude\pilot\live untrusted

## PR titles

- Slice: `feat(explorer-any-command): S<n> <title>`, the title lower-case first.
- Fix round: `fix(explorer-any-command): <what>`
- Feature PR: `feat(explorer-any-command): Explorer can run any command`
