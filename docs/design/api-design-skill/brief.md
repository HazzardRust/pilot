# Standing brief: api-design-skill

## Repository
`C:/Users/jrylk/Projects/pilot` (shared checkout, never work in it).

## Base and PR target
Base `feat/api-design-skill`, cut from `origin/hazzardrust-pilot`; the feature PR targets `hazzardrust-pilot`. Slice branches `feat/api-design-skill-s1`, `-s2`, `-s3`.

## Remote
Remote: origin

## Gate
`npm test` (`node scripts/gate.mjs`); `node scripts/check-provenance.mjs agents/ skills/ rules/`; `node scripts/measure-prompt.mjs`. Small-diff limit 400 changed lines per slice.

## Known flaky tests
"a 6 s deck still says why": failed once in CI on ubuntu at 661ab1f (5003 ms, the only failure; the same suite passed on the parent commit nine minutes earlier). Likely flaky, not established.

## Commit trailer
```
Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01NXgSFruvq9XekXYorRZrAj
```

## PR footer
```
🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NXgSFruvq9XekXYorRZrAj
```

## Live root
C:\Users\jrylk\.claude\pilot\live untrusted

## PR titles
- Slice: `feat(api-design-skill): S1 the architect reads an API against its whole surface`
- Slice: `feat(api-design-skill): S2 the fundamentalist walks a feature one API at a time`
- Slice: `feat(api-design-skill): S3 the fundamentalist counts efficiency and performance`
- Fix round: `fix(api-design-skill): <what>`
- Feature: `feat(api-design-skill): API design skill and an API-first fundamentalist`
