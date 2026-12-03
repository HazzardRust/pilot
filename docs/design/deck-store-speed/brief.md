# Brief: deck-store-speed

The facts every implementer of this feature shares. Read this first, then your slice file.

## Repository

`C:/Users/jrylk/Projects/pilot` (GitHub `HazzardRust/pilot`). Default branch `main`, pilot branch `hazzardrust-pilot`.
Never work in that shared checkout or in another session's worktree. Create your own beside it,
`pilot-deck-store-speed-s<n>`, and run `npm ci` there before the first test.

## Remote

Remote: origin

## Base and PR target

The base is `feat/deck-store-speed`, cut from `design/deck-store-speed`, itself on `origin/hazzardrust-pilot`
(80bddec5). A slice is a pushed branch `slice/deck-store-speed-s<n>`, integrated by the co-pilot into
`feat/deck-store-speed`; the feature PR targets `hazzardrust-pilot`.

## PR titles

- A slice: `feat(deck-store-speed): S<n> <title as in the artefact, lower-case first>`
- A fix round: `fix(deck-store-speed): <what>`
- The feature PR: `feat(deck-store-speed): a smaller live store and one parse per record ask`

## Commit trailer

Every commit ends with these two lines, copied exactly:

```
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01NXgSFruvq9XekXYorRZrAj
```

## PR footer

Every PR body ends with these lines, copied exactly:

```
🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NXgSFruvq9XekXYorRZrAj
```

## Live root

C:\Users\jrylk\.claude\pilot\live untrusted

## Artefact

`docs/design/deck-store-speed/architecture.md`, slices in `slices/S<n>.md`, measurements in `notes.md`. Terms (§4)
are fixed; locked decisions §5 are not moved by a slice. S2 runs after S1 and measures on S1's archived store copy.
The run's ADR is `docs/adr/0247-deck-store-speed.md` (S1); the landing numbers it.

## Tests

Nothing reaches GitHub, the live deck or `~/.claude/pilot` from a test. A deck test takes its own store
(`deck/testUtils.mjs`). Benchmarks run on a copy of `deck.json` and `machine.json` (`bench-deck.mjs --store <copy>`),
base and fix interleaved in one sitting.

## Gate command

```
npm ci
npm test
```

`npm test` runs `node scripts/gate.mjs`; `npm run test:quiet` for less output. One file: `node --test <file>`.

## Known flaky tests

None recorded.

## Diff limit

400 changed lines per slice. Past that, stop and ask `main`.
