# run-facts: implementer brief

## Repository

~/Projects/pilot (never work in the shared checkout)

## Base

`feat/run-facts`, cut from `hazzardrust-pilot`. PR target of the feature: `hazzardrust-pilot`.

Built only after build-in-layers (itm_70fd73309b49) has landed. Before S1 starts, the base is merged into `feat/run-facts` and the plan replanned: every path and line here was read at `origin/feat/build-in-layers` 79980647.

## Remote

Remote: origin

## Gate command

`npm test`. A slice runs its own test files and `pilot test --scope slice`.

## Known flaky tests

None confirmed. "a joined session is not joined twice" failed once on windows-latest at 2517f2af and was being re-run.

## The user's deck

Never touch the deck on port 4321. Never run `pilot deck --help`: it opens the user's live deck. Use `pilot deck --scratch`, in a browser and a Rune window. There is no database.

## Files other work is changing

- `agents/pilot-implementer.md` and `agents/pilot-co-pilot.md` are the user's (branch `docs/short-prompts`): never edit them. That session may also change `hooks/shell-write-guard.js` and add checks in `hooks/`.
- `links-open` changes `deck/ui/render-strip.mjs`, `deck/view/status.mjs` and `deck/rune/src/theme.rs`.

## Line bars

800 lines a file: `deck/server-routes.mjs` 798, `deck/store-runs.mjs` 797, `scripts/integrate.mjs` 780.

## Commit trailer

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>

## PR footer

🤖 Generated with [Claude Code](https://claude.com/claude-code)

## Live root

~/.claude/pilot/live untrusted

## PR titles

- Slice: `feat(run-facts): S<n> <title>`, the title lower-case first.
- Fix round: `fix(run-facts): <what>`
- Feature PR: `feat(run-facts): progress recorded by the tools`
