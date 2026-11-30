# idle-listen brief

## Repository

C:/Users/jrylk/Projects/pilot (`HazzardRust/pilot`). The shared checkout is far behind; never work in it. Read source in your worktree, not the installed plugin cache (0.9.11), which is older under the same version.

## Base

`feat/idle-listen`, cut from `hazzardrust-pilot` at the design tip. PR target: `hazzardrust-pilot`. (`pilot base` prints `base main` from the stale cache, ADR 0231; the run's base is `hazzardrust-pilot`.)

## Remote

Remote: origin

## Gate

`npm run test:quiet`, plus each slice's own verification line; `claude plugin validate .` on a slice touching `hooks/`.

## Known flaky

- `doctor-worktrees.test` and `gate2-base.test` go red beside heavy parallel load, green alone.
- Rust LNK1104 under concurrent gates with the old installed plugin.
- `deck/items.mjs` and `deck/server-wait.mjs` sit at the 800-line facade bar.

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

- Slice: `feat(idle-listen): S<n> <title>`, the title lower-case first.
- Fix round: `fix(idle-listen): <what>`
- Feature: `feat(idle-listen): an idle pilot keeps listening an hour, then lets go and is woken by the deck`
