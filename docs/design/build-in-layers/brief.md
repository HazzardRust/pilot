# build-in-layers: implementer brief

## Repository

C:/Users/jrylk/Projects/pilot (never work in the shared checkout)

## Base

feat/build-in-layers, cut from hazzardrust-pilot. PR target of the feature: hazzardrust-pilot.

Built only after Picture first (itm_54f03933ff50) has landed or its trial has failed. If it landed, the base is merged and the plan replanned before S1 starts.

## Remote

Remote: origin

## Gate command

`npm test` (runs `node scripts/gate.mjs`). The computer is shared: a slice runs its own test files and `pilot test --scope slice`; the full suite runs once, at the landing.

## Known flaky tests

None were handed over. A test that fails alone and passes on a second run is reported, not ignored.

## The user's deck

No implementer or reviewer touches the deck on port 4321, and none runs `pilot deck` without `--scratch`. Scratch decks run on a copy of the store.

**Exception, for QA only (L8).** `agents/pilot-qa.md` tells QA to use a scratch deck and a scratch clone for this package. The user chose otherwise for one step: a real ticket is built on their own deck, running this feature's unlanded code. Follow "How QA runs the real ticket" in `architecture.md` step by step: scratch deck first, no landing running, the user told before the stop and after the installed deck is back, a store backup before the swap. Everything else QA does stays on a scratch deck.

## Line bars

800 lines a file. Now: `deck/items.mjs` 799, `deck/store-items.mjs` 798, so both are edited in place. Prompt headroom in tokens: architect 42, pilot 49 (`node scripts/measure-prompt.mjs`), so added words are paid for by deleted ones.

## Commit trailer

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>

## PR footer

🤖 Generated with [Claude Code](https://claude.com/claude-code)

## Live root

C:\Users\jrylk\.claude\pilot\live untrusted

## PR titles

- Slice: `feat(build-in-layers): S<n> <title>`, the title lower-case first.
- Fix round: `fix(build-in-layers): <what>`
- Feature PR: `feat(build-in-layers): one agent builds the whole piece`
