# Brief: opportunity-analyst

The facts every implementer of this feature shares. Read this first, then your slice file.

## Repository

`C:/Users/jrylk/Projects/pilot` (GitHub `HazzardRust/pilot`). Default branch `main`, pilot branch `hazzardrust-pilot`.
Never work in that shared checkout or in another session's worktree. Create your own beside it,
`pilot-opportunity-analyst-s<n>`, with `pilot worktrees add --run opportunity-analyst`, and run `npm ci` there before the first test.

## Remote

Remote: origin

## Base and PR target

The base is `feat/opportunity-analyst`, cut from `design/opportunity-analyst`, itself on `origin/hazzardrust-pilot`
(80bddec5). A slice is a pushed branch `slice/opportunity-analyst-s<n>`, integrated by the co-pilot into
`feat/opportunity-analyst`; the feature PR targets `hazzardrust-pilot`.

## PR titles

- A slice: `feat(opportunity-analyst): S<n> <title as in the artefact, lower-case first>`
- A fix round: `fix(opportunity-analyst): <what>`
- The feature PR: `feat(opportunity-analyst): opportunity analyst`

## Commit trailer

Every commit ends with these two lines, copied exactly:

```
Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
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

`docs/design/opportunity-analyst/architecture.md`, slices in `slices/S<n>.md`, sources and raw-material notes in
`notes.md`. Terms (§4) are fixed; locked decisions §5 are not moved by a slice. The run's ADR is
`docs/adr/0248-opportunity-analyst.md` (S5); the landing numbers it.

## Overlap

`feat/fundamentalist-evidence` lands first and edits `agents/pilot.md` and `scripts/test/pilot-agents.test.mjs`.
S3 and S4 take it by `git merge`, never a rebase of a pushed branch, and re-measure the pilot's size pin after.

## Tests

Nothing reaches GitHub, the live deck or `~/.claude/pilot` from a test. A deck test takes its own store
(`deck/testUtils.mjs`). A scratch-deck run uses `pilot deck --scratch`, stopped with `pilot deck --stop <pid>`.
`cargo test` in `deck/rune` for S1's theme arm.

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
