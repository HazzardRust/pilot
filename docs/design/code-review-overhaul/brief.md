# Brief: code-review-overhaul

These are the facts every implementer of this feature shares. Read this first, then your slice file.

## Repository

`C:/Users/jrylk/Projects/pilot` (GitHub `HazzardRust/pilot`). Never work in that shared checkout or in another
session's worktree. Create your own with `pilot worktrees add --run code-review-overhaul`, named
`pilot-code-review-overhaul-s<n>`, and run `npm ci` there before the first test.

## Remote

Remote: origin

## Base and PR target

The base is `feat/code-review-overhaul`. It was cut from `design/code-review-overhaul`, which sits on
`origin/feat/gate-tooling` (fc8fdca9, not yet landed). A slice is a pushed branch, `slice/code-review-overhaul-s<n>`,
which the co-pilot integrates into `feat/code-review-overhaul`. The feature PR targets `feat/gate-tooling`.

## Gate command

`npm test` (`node scripts/gate.mjs`). For the slice's own tests: `node --test <files>`.

## Known flaky tests

None recorded.

## Overlap

`feat/leaner-runs` (#250) edits `agents/pilot-implementer.md`, `rules/orchestration.md` and
`scripts/shipped-rules.json`, one line each. Those are S3's and S4's files, so rebase onto it if it lands first.

## Live root

C:\Users\jrylk\.claude\pilot\live untrusted

## PR titles

- A slice: `feat(code-review-overhaul): S<n> <title as in the artefact, lower-case first>`
- A fix round: `fix(code-review-overhaul): <what>`
- The feature PR: `feat(code-review-overhaul): slice review on Anthropic's method`

## Commit trailer

Every commit ends with these two lines, copied exactly:

```
Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01NXgSFp79SgrLA8H63dAqCW
```

## PR footer

Every PR body ends with these lines, copied exactly:

```
🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NXgSFp79SgrLA8H63dAqCW
```
