# Standing brief: fundamentalist-extensibility

## Repository
`C:/Users/jrylk/Projects/pilot` (shared checkout, never work in it).

## Base and PR target
Base `feat/fundamentalist-extensibility`, cut from `origin/hazzardrust-pilot`; the feature PR targets `hazzardrust-pilot`. Slice branch `feat/fundamentalist-extensibility-s1`.

## Remote
Remote: origin

## Gate
`npm test` (`node scripts/gate.mjs`); `node scripts/check-provenance.mjs agents/ skills/ rules/`; `node scripts/measure-prompt.mjs`. Slice diff limit 150 lines.

## Known flaky tests
`doctor-worktrees.test` and `gate2-base.test` go red under heavy parallel load, green alone.

## Commit trailer
```
Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01NXgSFpqUdj1dNXfoGcHHUw
```

## PR footer
```
🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NXgSFpqUdj1dNXfoGcHHUw
```

## Live root
C:\Users\jrylk\.claude\pilot\live untrusted

## PR titles
- Slice: `feat(fundamentalist-extensibility): S1 the fundamentalist judges extensibility`
- Fix round: `fix(fundamentalist-extensibility): <what>`
- Feature: `feat(fundamentalist-extensibility): the fundamentalist judges extensibility`
