# Brief: release-on-version-bump

The facts every implementer of this feature shares. Read this first, then your slice file.

## Repository

`C:/Users/jrylk/Projects/pilot` (GitHub `HazzardRust/pilot`, public). Never work in that checkout or in another
session's worktree. Create your own beside it, named `pilot-release-on-version-bump-s<n>`, and run `npm ci` in it
before the first test run.

## Base and PR target

The base is `feat/release-on-version-bump`, cut from `design/release-on-version-bump`, which carries
`origin/hazzardrust-pilot` at be3c77e (`pilot base`: `base hazzardrust-pilot be3c77e9`). The feature PR targets
`hazzardrust-pilot`; the deck opens it as a draft. A slice is a pushed branch `slice/release-on-version-bump-s<n>`,
integrated by the co-pilot with `pilot integrate`; never a PR.

## Remote

Remote: origin

## Gate command

- A slice gate: `npm run test:changed -- --since=<base sha>`, then read its scope line.
- The full suite, only where the slice says so: `npm run test:quiet`.
- `node --test scripts/test/rune-pin.test.mjs` for the plan and pin tests.
- The feature PR's `Rune release` run (pull_request path: build and pin only, no public write).

## Diff limit

400 changed lines for the whole feature; past it, stop and ask `main`. Files outside `.github/workflows/`,
`scripts/rune-pin.mjs`, `deck/rune/release.json`, their tests and docs: stop and ask `main`.

## Known flaky

None known: the full suite was 5679 pass, 0 fail at be3c77e. The suite writes the live deck store unless a test
uses a scratch `PILOT_DECK_DIR`; every child process passes `windowsHide: true`.

## Public writes

No slice publishes a release, pushes a tag or dispatches the workflow (A2): the first real release, v0.9.12,
fires when the feature lands on `hazzardrust-pilot`, and QA reads it then. Pushing a workflow file needs the
`workflow` scope (`gh auth status` held it on 2026-11-26); a refused push goes to `main`.

## Commit trailer

Every commit ends with these two lines, copied exactly:

```
Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01NXgSFq1Rge2yhXPLiMQrLL
```

## PR footer

```
🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NXgSFq1Rge2yhXPLiMQrLL
```

## Live root

C:\Users\jrylk\.claude\pilot\live untrusted

## PR titles

- A slice: `feat(release-on-version-bump): S<n> <title as in the artefact, lower-case first>`
- A fix round: `fix(release-on-version-bump): <what>`
- The feature PR: `feat(release-on-version-bump): Release on version bump`
