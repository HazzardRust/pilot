# Brief: rows-only-tables

The facts every implementer of this feature shares. Read this first, then your slice file.

## Repository

`C:/Users/jrylk/Projects/pilot` (GitHub `HazzardRust/pilot`). Pilot branch `hazzardrust-pilot`. Never work in that
shared checkout or in another session's worktree. Create your own beside it, `pilot-rows-only-tables-s<n>`, and run
`npm ci` there before the first test.

## Remote

Remote: origin

## Base and PR target

The base is `feat/rows-only-tables`, cut from `design/rows-only-tables`, itself on `origin/hazzardrust-pilot`
(176be973; CI red there is a cancelled duplicate run, the push run is green). A slice is a pushed branch
`slice/rows-only-tables-s<n>`, integrated by the co-pilot into `feat/rows-only-tables`; the feature PR targets
`hazzardrust-pilot`.

## PR titles

- A slice: `feat(rows-only-tables): S<n> <title as in the artefact, lower-case first>`
- A fix round: `fix(rows-only-tables): <what>`
- The feature PR: `feat(rows-only-tables): A pipe table without a delimiter row renders as a table`

## Commit trailer

Every commit ends with these two lines, copied exactly:

```
Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01NXgSFoksYpz2KnBjTkiWkn
```

## PR footer

Every PR body ends with these lines, copied exactly:

```
🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NXgSFoksYpz2KnBjTkiWkn
```

## Live root

C:\Users\jrylk\.claude\pilot\live untrusted

## Artefact

`docs/design/rows-only-tables/architecture.md`, slice in `slices/S1.md`. Terms (§4) are fixed; locked decisions §5
are not moved by a slice. The run's ADR is `docs/adr/NNNN-rows-only-tables.md` (S1); the landing numbers it.

## Tests

`node --test deck/test/markdown.test.mjs` for the slice. Nothing reaches GitHub, the live deck on 4321 or a real
remote from a test.

## Gate command

```
npm ci
npm test
```

`npm test` runs `node scripts/gate.mjs`; the full gate takes 12-16 min. Spawn ceilings in `scripts/gate.mjs` are
pinned (13698, or 12220 once land-again-kept lands); this run adds no spawn, so they stay as they are.

## Known flaky tests

- `scripts/test/evidence-mutation.test.mjs` "the cap holds": 51 s alone against a 60 s timeout; times out under full-suite load.
- Rust `act_deck::add_and_remove_deck_land`: failed once in the full suite, passes alone.
- `handoff-lineage-remote.test.mjs`: fails 2 standalone without gh auth; green under `pilot test`.

## Live verification

A scratch deck only (`pilot deck --scratch`, stopped by its pid), seeded from `pilot store export` (A1). Open thread
`itm_77a2410270b3`, post the verbatim rows-only reply, GET the thread and count `<table>`; screenshot the page.
The store export holds the user's data: never commit it or a fixture copied whole from it.

## Diff limit

150 changed lines of production code. Past that, stop and ask `main`.
