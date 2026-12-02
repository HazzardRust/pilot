# idle-session-start brief

## Repository

C:/Users/jrylk/Projects/pilot (`HazzardRust/pilot`). The shared checkout sits on `main`, far behind; never work in it. Read source in your worktree, not the installed plugin cache.

## Base

`feat/idle-session-start`, cut from `hazzardrust-pilot` at the design tip. PR target: `hazzardrust-pilot`.

## Remote

Remote: origin

## Gate

`npm run test:quiet`, plus the slice's own verification line. QA and every `run` behaviour use a seeded scratch deck (`pilot deck --scratch --seed-store`, short `PILOT_IDLE_MINUTES`), never the live deck at 127.0.0.1:4321; no migrations, no database.

## Known flaky

None known; the sync's full suite was 5770 pass, 0 fail.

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

- Slice: `feat(idle-session-start): S<n> <title>`, the title lower-case first.
- Fix round: `fix(idle-session-start): <what>`
- Feature: `feat(idle-session-start): idle let-go counts the session's start`
