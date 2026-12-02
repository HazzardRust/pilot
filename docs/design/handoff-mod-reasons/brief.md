# Brief: handoff-mod-reasons

The facts every implementer of this feature shares. Read this first, then your slice file.

## Repository

`C:/Users/jrylk/Projects/pilot` (GitHub `HazzardRust/pilot`, public). Never work in that checkout or in another
session's worktree. Create your own beside it, named `pilot-handoff-mod-reasons-s<n>`, and run `npm ci` in it
before the first test run.

## Base and PR target

The base is `feat/handoff-mod-reasons`, cut from `design/handoff-mod-reasons`, which carries
`origin/hazzardrust-pilot` at 7906c32 (`pilot base`: `base hazzardrust-pilot 7906c32b`; CI red there on ubuntu,
macos and windows, pre-existing, not this run's to fix). The feature PR targets `hazzardrust-pilot`; the deck opens
it as a draft. A slice is a pushed branch `slice/handoff-mod-reasons-s<n>`, integrated by the co-pilot with
`pilot integrate`; never a PR.

## Remote

Remote: origin

## Gate command

- A slice gate: `npm run test:changed -- --since=<base sha>`, then read its scope line.
- The slice's own `node --test` files, named in its Verification line.
- The full suite, only at QA: `npm run test:quiet`. Base CI is red at 7906c32: compare failures to the base's.

## Diff limit

400 changed lines per slice; past it, stop and ask `main`. A file outside your slice's Files owned: stop and ask.

## Known flaky

None known: the full suite was 5679 pass, 0 fail at be3c77e. The suite writes the live deck store unless a test
uses a scratch `PILOT_DECK_DIR`; every child process passes `windowsHide: true`.

## Live data

Never write the real `~/.claude/pilot/wrapper.log` or `~/.claude/pilot-inbox/claims`: tests set `HOME` and
`USERPROFILE` to a scratch directory, and a stub deck listens on a scratch `PILOT_DECK_PORT`, never 4321.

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

- A slice: `feat(handoff-mod-reasons): S<n> <title as in the artefact, lower-case first>`
- A fix round: `fix(handoff-mod-reasons): <what>`
- The feature PR: `feat(handoff-mod-reasons): Hand-off mod says why it did nothing`
