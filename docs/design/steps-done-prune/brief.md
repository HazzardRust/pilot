# steps-done-prune: implementer brief

## Repository

C:\Users\jrylk\Projects\pilot (shared checkout: never work in it; one worktree per slice).

## Base

`feat/steps-done-prune`, cut from `origin/hazzardrust-pilot` (the installed `pilot base` prints `base main e13f2364`, the stale plugin cache, ADR 0231). Slice branches `slice/steps-done-prune-s<n>` from `origin/feat/steps-done-prune`.

## PR target

`feat/steps-done-prune` → `hazzardrust-pilot`; slices are pushed branches integrated by the co-pilot, never PRs.

## Remote

Remote: origin

## Gate

`npm run test:quiet` (`node scripts/gate.mjs`), once on the final state. Rune: `cargo test --manifest-path deck/rune/Cargo.toml --test deck`.

## Known flaky tests

- Rust LNK1104 when gates run at once (fixed on the pilot branch by the last run's S8; may still show under the installed plugin).
- `doctor-worktrees.test` and `gate2-base.test` red beside heavy parallel load, green alone.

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

- Slice: `feat(steps-done-prune): S<n> <title>`, the title lower-case first.
- Fix round: `fix(steps-done-prune): <what>`.
- Feature PR: `feat(steps-done-prune): Human steps: Done on the card`.

## Environment

QA: the deck from QA's worktree on a spare port, never 4321; any prune against a scratch bare origin, never the real origin. No credential is needed.
