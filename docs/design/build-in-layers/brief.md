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

**The one exception (L8).** `agents/pilot-qa.md` keeps QA on a scratch deck and a scratch clone for this package, and QA stays there. The user chose otherwise for one step after QA's walkthrough: a real ticket is built on their own deck, running this feature's unlanded code. The pilot does that step, by "How the real ticket runs" in `architecture.md`, and only after the user's Yes to its question. That Yes is the only permission to stop their deck. No other agent stops, starts or swaps it.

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
