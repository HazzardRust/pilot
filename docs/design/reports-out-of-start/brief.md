# Standing brief: reports-out-of-start

## Repository
`C:/Users/jrylk/Projects/pilot` (shared checkout, never work in it).

## Base and PR target
Base `feat/reports-out-of-start`, cut from `origin/hazzardrust-pilot`; the feature PR targets `hazzardrust-pilot`. Slice branches `slice/reports-out-of-start-s1`, `-s2`.

## Remote
Remote: origin

## Gate
`npm test` (`node scripts/gate.mjs`); `node scripts/check-provenance.mjs agents/ skills/ rules/`; `node scripts/measure-prompt.mjs`. A new worktree needs `npm ci` first. Small-diff limit 150 changed lines per slice: past it, stop and tell main.

## Known flaky tests
- `deck/test/gate1-lineage.test.mjs` is red locally without gh auth.
- The spawn-count ceilings in `scripts/gate.mjs` are tight (tip reported +2 over its pins).
- `glossary.test.mjs` pins a term count: add no GLOSSARY term without its pin.
- "a 6 s deck still says why": failed once in CI on ubuntu at 661ab1f; likely flaky, not established.

## Commit trailer
```
Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01NXgSFr1CZFVHNwdiH1tkuJ
```

## PR footer
```
🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NXgSFr1CZFVHNwdiH1tkuJ
```

## Live root
C:\Users\jrylk\.claude\pilot\live untrusted

## QA environment
A scratch deck on a temp `PILOT_DECK_DIR`, run from the worktree's `bin/pilot.mjs`, not the installed plugin on PATH (A2).

## PR titles
- Slice: `feat(reports-out-of-start): S1 the deck keeps reports and ticket bodies out of a start`
- Slice: `feat(reports-out-of-start): S2 the pilot's first turn reads only what waits on it`
- Fix round: `fix(reports-out-of-start): <what>`
- Feature: `feat(reports-out-of-start): a fresh pilot session starts lean`
