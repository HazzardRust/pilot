# Brief: process-records

The facts every implementer of this feature shares. Read this first, then your slice file.

## Repository

`C:/Users/jrylk/Projects/pilot` (GitHub `HazzardRust/pilot`). Pilot branch `hazzardrust-pilot`. Never work in
that shared checkout (297 commits behind) or in another session's worktree. Create your own beside it with
`pilot worktrees add --run process-records`, as `pilot-process-records-s<n>`, and run `npm ci` there first.

## Remote

Remote: origin

## Base and PR target

The base is `feat/process-records`, cut from `design/process-records`, itself on `origin/hazzardrust-pilot`
(e974b0a5). A slice is a pushed branch `slice/process-records-s<n>`, integrated by the co-pilot into
`feat/process-records`; the feature PR targets `hazzardrust-pilot`.

## PR titles

- A slice: `feat(process-records): S<n> <title as in the artefact, lower-case first>`
- A fix round: `fix(process-records): <what>`
- The feature PR: `feat(process-records): QA and implementer process records`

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

`docs/design/process-records/architecture.md`, slices in `slices/S<n>.md`. Terms (§4) are fixed; §5 is not moved
by a slice. S3 reads S1's `QA_REFS` and S2's paragraph from the integration branch by name. The run's ADR is
`docs/adr/NNNN-process-records.md` (S1); the landing numbers it.

## Gate command

```
npm ci
npm test
```

`npm test` runs `node scripts/gate.mjs`. One file: `node --test <file>`.

## Known flaky tests

- The view-pool hung-worker test, `deck/test/view-pool-failure.test.mjs` (audit F4, itm_0385640d8802).
- One rune-deck 5 s timeout test.

## Live verification

A scratch deck on this Windows machine, started from Git Bash in your own worktree with `pilot deck --scratch`,
stopped with `pilot deck --stop <pid>`; never the user's deck on 4321. No migrations.

## Diff limit

200 changed lines per slice. Past that, stop and ask `main`.
