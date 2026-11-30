# Brief: debugging-workflow

The facts every implementer of this feature shares. Read this first, then your slice file.

## Repository

`C:/Users/jrylk/Projects/pilot` (GitHub `HazzardRust/pilot`, public). Never work in that checkout or in another
session's worktree. Create your own beside it, named `pilot-debugging-workflow-s<n>`, and run `npm ci` in it
before the first test run.

## Base and PR target

The base is `feat/debugging-workflow`, cut from `design/debugging-workflow`, which carries
`origin/hazzardrust-pilot` at 7906c32b (`pilot base`: `base hazzardrust-pilot 7906c32b`). The feature PR targets
`hazzardrust-pilot`; the deck opens it as a draft. A slice is a pushed branch `slice/debugging-workflow-s<n>`,
integrated by the co-pilot with `pilot integrate`; never a PR.

## Remote

Remote: origin

## Gate command

- A slice gate: `npm run test:changed -- --since=<base sha>`, then read its scope line.
- The full suite, only where the slice says so: `npm run test:quiet`.
- `node "${CLAUDE_PLUGIN_ROOT}/scripts/check-slices.mjs"` is the architect's, not a slice gate.

## Diff limit

400 changed lines per slice; past it, stop and ask `main`. A file outside the slice's Files owned: stop and ask `main`.

## Known flaky

None known as flaky. Pre-existing red on the base: `deck/test/launch.test.mjs:159` "pilot deck prints the open line,
not the secret" fails on CI ubuntu at 7906c32b (run 46385898537: 5692 pass, 1 fail; macos-latest also red, unchecked).
It is not this feature's: report it, do not fix it. The suite writes the live deck store unless a test uses a scratch
`PILOT_DECK_DIR`; every child process passes `windowsHide: true`.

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

- A slice: `feat(debugging-workflow): S<n> <title as in the artefact, lower-case first>`
- A fix round: `fix(debugging-workflow): <what>`
- The feature PR: `feat(debugging-workflow): Problem analysis` (PR #178)
