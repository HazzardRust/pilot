# Brief: rune-read-receipts

The facts every implementer of this feature shares. Read this first, then your slice file.

## Repository

`C:/Users/jrylk/Projects/pilot` (GitHub `HazzardRust/pilot`). Never work in that shared checkout or in another
session's worktree. Create your own beside it, `pilot-rune-read-receipts-s<n>`, and run `npm ci` there before the
first test.

## Remote

Remote: origin

## Base and PR target

The base is `feat/rune-read-receipts`, cut from `design/rune-read-receipts`, itself on `origin/hazzardrust-pilot`
(d4e27341). A slice is a pushed branch `slice/rune-read-receipts-s<n>`, integrated into `feat/rune-read-receipts`;
the feature PR targets `hazzardrust-pilot`.

## PR titles

- A slice: `feat(rune-read-receipts): S<n> <title as in the artefact, lower-case first>`
- A fix round: `fix(rune-read-receipts): <what>`
- The feature PR: `feat(rune-read-receipts): Rune shows read receipts`

## Commit trailer

```
Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01NXgSFqquige3AMug6Bhovd
```

## PR footer

```
🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NXgSFqquige3AMug6Bhovd
```

## Live root

C:\Users\jrylk\.claude\pilot\live untrusted

## Artefact

`docs/design/rune-read-receipts/architecture.md`, slices in `slices/S<n>.md`. Terms (§4) are fixed; locked decisions
(§5) are not moved by a slice. A later slice reads an earlier slice's seam from the integration branch by name. The
run's ADR is `docs/adr/0262-rune-read-receipts.md` (S1); the landing numbers it.

## Tests

A Rune test goes in an existing module under `deck/rune/tests/deck/` that the slice owns; never add a `mod` line to
`tests/deck/main.rs`. Rune tests seed a scratch deck through `tests/deck/support`; a view test takes its own store
(`deck/testUtils.mjs`). Nothing reaches GitHub, the live deck on 4321 or the installed Rune.

## Gate command

```
npm ci
npm test
```

`npm test` runs `node scripts/gate.mjs`, which runs `cargo fmt --check` and `cargo test` for `deck/rune` on Windows.
One file: `node --test <file>`; one Rune module: `cd deck/rune && cargo test <name>`. The gate's spawn ceilings may be
re-pinned on the base today (analyst-proposal-shape); merge the base, never re-pin them in a slice.

## Known flaky tests

`deck/test/classifier-log.test.mjs`, the "checked by findCredential in under 50 ms" timing family (52.6 ms under local
load on 2026-12-05; 115.8 ms on macos-latest CI on 2026-12-06, code untouched).

## Live verification

The Rune app built from your worktree (`cd deck/rune && cargo run`), pointed by `PILOT_DECK_PORT` and
`PILOT_DECK_DIR` at a scratch deck seeded from `pilot store export`. Never the live deck, never the installed Rune.

## Vocabulary

vocabulary-guard fails an artefact or doc holding a retired word (its list is in the guard); for a unit of work
write "slice", "step" or "job".

## Diff limit

400 changed lines per slice. Past that, stop and ask `main`.
