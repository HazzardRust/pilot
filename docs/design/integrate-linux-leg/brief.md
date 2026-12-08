# integrate-linux-leg: implementer brief

## Repository

`HazzardRust/pilot`, checkout `C:/Users/jrylk/Projects/pilot` (shared: never work in it).

## Base

`feat/integrate-linux-leg`, cut from `feat/handoff-trace` (A1). Slices branch from and integrate into `feat/integrate-linux-leg`.

## PR target

None per slice: a slice is a pushed branch the co-pilot integrates. The feature PR is `feat/integrate-linux-leg` → `feat/handoff-trace`, opened as a draft by the deck.

## Remote

Remote: origin

## Gate command

`npm test` (`node scripts/gate.mjs`); one file: `node --test <file>`.

## Known flaky tests

The 50 ms credential-scan wall-clock test fails under load in the full local run and passes alone (143/143); ticket itm_92aa4b1932ba replaces it.
The base is red on `scripts/test/glossary.test.mjs:63` (`119 !== 115`) at cdd453a; not this run's to fix.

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

## PR titles

- Slice: `feat(integrate-linux-leg): S<n> <title>`, the title lower-case first.
- Fix round: `fix(integrate-linux-leg): <what>`.
- Feature PR: `feat(integrate-linux-leg): integrate waits on the Linux leg only`.
