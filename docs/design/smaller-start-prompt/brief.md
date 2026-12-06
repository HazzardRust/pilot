# Standing brief: smaller-start-prompt

## Repository
`C:/Users/jrylk/Projects/pilot` (shared checkout, never work in it).

## Base and PR target
Base `feat/smaller-start-prompt`, cut from `origin/hazzardrust-pilot` (d4e27341); the feature PR targets `hazzardrust-pilot`. Slice branches `slice/smaller-start-prompt-s<n>`.

## Remote
Remote: origin

## Gate
`npm test` (`node scripts/gate.mjs`); `node scripts/check-provenance.mjs agents/ skills/ rules/`; `node scripts/measure-prompt.mjs`; from S1 on, `node scripts/measure-start.mjs`. A new worktree needs `npm ci` first. Small-diff limit 400 changed lines per slice: past it, stop and tell main. S2's repoint is mechanical across ~38 test files and may pass the limit: tell main with the count before going on.

## Known flaky tests
- `deck/test/gate1-lineage.test.mjs` is red locally without gh auth.
- The spawn-count ceilings in `scripts/gate.mjs` are tight (tip reported +2 over its pins).
- `glossary.test.mjs` pins a term count: add no GLOSSARY term without its pin.
- "a 6 s deck still says why": failed once in CI on ubuntu at 661ab1f; likely flaky, not established.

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

## QA environment
A scratch repo with a fresh `pilot start` from the feature worktree's plugin; start size read from that session's real request transcript; no live deck, a scratch deck on a temp `PILOT_DECK_DIR` from the worktree's `bin/pilot.mjs`, not the installed plugin on PATH (L15).

## PR titles
- Slice: `feat(smaller-start-prompt): S1 the start text is measured, pinned, and one step reads from a skill`
- Slice: `feat(smaller-start-prompt): S2 every pilot pin reads through pilot-prose`
- Slice: `feat(smaller-start-prompt): S3 planning is read when a ticket is planned`
- Slice: `feat(smaller-start-prompt): S4 building, concluding and problems are read at their step`
- Slice: `feat(smaller-start-prompt): S5 agent descriptions carry routing text only`
- Slice: `feat(smaller-start-prompt): S6 the always-loaded rules keep only their own law`
- Slice: `feat(smaller-start-prompt): S7 the start pins sit at the target and a real session is measured`
- Slice: `feat(smaller-start-prompt): S8 the run record keeps gate and agent times`
- Slice: `feat(smaller-start-prompt): S9 CI has one skill and blocks once per landing`
- Slice: `feat(smaller-start-prompt): S10 no CI on a draft PR into a feature branch`
- Slice: `feat(smaller-start-prompt): S11 review and QA start at the last integrate`
- Slice: `feat(smaller-start-prompt): S12 QA makes the review's fixes`
- Slice: `feat(smaller-start-prompt): S13 the opportunity analyst also takes ideas`
- Slice: `feat(smaller-start-prompt): S14 the implementer reads its own slice; the fact sheet is gone`
- Fix round: `fix(smaller-start-prompt): <what>`
- Feature: `feat(smaller-start-prompt): a lean pilot start and a faster ticket tail`
