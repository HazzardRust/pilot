# Brief: land-pulls-main

The facts every implementer of this feature shares. Read this first, then your slice file.

## Repository

`C:/Users/jrylk/Projects/pilot` (GitHub `HazzardRust/pilot`). Default branch `main`, pilot branch
`hazzardrust-pilot`. Never work in that shared checkout (it is on `main`, far behind) or in another session's
worktree. Create your own beside it, `pilot-land-pulls-main-s<n>`, and run `npm ci` there before the first test.

## Remote

Remote: origin

## Base and PR target

The base is `feat/land-pulls-main`, cut from `design/land-pulls-main`, itself on `origin/feat/handoff-trace`
(cdd453aa, a concluding run whose CI is red on the glossary test only). A slice is a pushed branch
`slice/land-pulls-main-s<n>`, integrated by the co-pilot into `feat/land-pulls-main`; the feature PR targets
`feat/handoff-trace` until that run lands, then `hazzardrust-pilot`.

## PR titles

- A slice: `feat(land-pulls-main): S<n> <title as in the artefact, lower-case first>`
- A fix round: `fix(land-pulls-main): <what>`
- The feature PR: `feat(land-pulls-main): A landing brings main into the pilot branch first`

## Commit trailer

Every commit ends with these two lines, copied exactly:

```
Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01NXgSFqquige3AMug6Bhovd
```

## PR footer

Every PR body ends with these lines, copied exactly:

```
🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NXgSFqquige3AMug6Bhovd
```

## Live root

C:\Users\jrylk\.claude\pilot\live untrusted

## Artefact

`docs/design/land-pulls-main/architecture.md`, slices in `slices/S<n>.md`. Terms (§4) are fixed; locked decisions
§5 are not moved by a slice. S2 reads S1's main step in `scripts/land.mjs` from the integration branch. The run's ADR
is `docs/adr/NNNN-land-pulls-main.md` (S2); the landing numbers it.

## Tests

Nothing reaches GitHub or a real remote from a test. Land tests build temp repositories with
`scripts/test/lib/land-repos.mjs` (`repos`, `commitFile`, `fakeGh`, `passing`, `mainSays`); spawn counts with
`scripts/test/lib/count-git.mjs`. Patterns: `scripts/test/land-conflict.test.mjs`, `scripts/test/sync-resume.test.mjs`.

## Gate command

```
npm ci
npm test
```

`npm test` runs `node scripts/gate.mjs`; `pilot test` runs it in a gate slot. One file: `node --test <file>`.

## Known flaky tests

None recorded in the repository's docs. Environment-dependent: `scripts/test/land-pin.test.mjs`'s git-spawn bar reads
30 against 27 under bare `node --test` on this machine (red on the base too); it is green under CI's gate. Judge it
under `pilot test` only. The base's CI red is `the repository's glossary is clean`, pre-existing.

## Live verification

No GUI. The surface is the `pilot land` CLI: run it in temp repositories as the slice tests do. QA's live check is
the release PR's `mergeable` after this feature's own landing (spec 7).

## Diff limit

400 changed lines per slice. Past that, stop and ask `main`.
