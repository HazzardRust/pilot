# Brief: evidence-trailers

The facts every implementer of this feature shares. Read this first, then your slice file.

## Repository

`C:/Users/jrylk/Projects/pilot` (GitHub `HazzardRust/pilot`). Pilot branch `hazzardrust-pilot`. Never work in
the shared checkout or in another session's worktree. Create your own beside it with
`pilot worktrees add --run evidence-trailers`, as `pilot-evidence-trailers-s<n>`, and run `npm ci` there first.

## Remote

Remote: origin

## Base and PR target

The base is `feat/evidence-trailers`, cut from `design/evidence-trailers`, itself on `origin/hazzardrust-pilot`
(3f939557). A slice is a pushed branch `slice/evidence-trailers-s<n>`, integrated into `feat/evidence-trailers`;
the feature PR targets `hazzardrust-pilot`.

## PR titles

- A slice: `feat(evidence-trailers): S<n> <title as in the artefact, lower-case first>`
- A fix round: `fix(evidence-trailers): <what>`
- The feature PR: `feat(evidence-trailers): Evidence trailers in the run record`

## Commit trailer

Every commit ends with these two lines, copied exactly:

```
Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01NXgSFs3ENpVy1JNrAn5rDc
```

## PR footer

Every PR body ends with these lines, copied exactly:

```
🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NXgSFs3ENpVy1JNrAn5rDc
```

## Live root

C:\Users\jrylk\.claude\pilot\live untrusted

## Artefact

`docs/design/evidence-trailers/architecture.md`, slices in `slices/S<n>.md`. Terms (§4) are fixed; §5 is not moved
by a slice. S2 reads S1's `scripts/trailers.mjs` and the `trailers` record field from the integration branch by
name. The run's ADR is `docs/adr/NNNN-evidence-trailers.md` (S1); the landing numbers it.

## Gate command

```
npm ci
npm test
```

`npm test` runs `node scripts/gate.mjs`. One file: `node --test <file>`.

## Known flaky tests

None known on this base.

## Live verification

A scratch deck on this Windows machine, started from Git Bash in your own worktree with `pilot deck --scratch`,
stopped with `pilot deck --stop <pid>`; never the user's deck on 4321. No migrations.

## Diff limit

250 changed lines per slice. Past that, stop and ask `main`.
