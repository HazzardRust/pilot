# no-main-cut brief

## Repository

C:/Users/jrylk/Projects/pilot (`HazzardRust/pilot`). The shared checkout is on a stale `main`; never work in it.

## Base

`feat/no-main-cut`, cut from `origin/hazzardrust-pilot` at the design tip. PR target: `hazzardrust-pilot`. The installed `pilot base` (plugin cache 0.9.11) still prints `base main`; ignore it (ADR 0231).

## Remote

Remote: origin

## Gate

`npm run test:quiet` (the full suite, quiet reporter; over 10 minutes), plus each slice's own verification line. A single test file needs `PILOT_BRANCH=pilot` set (the gate sets it for the suite, `scripts/gate.mjs:162`).

## Small-diff limit

400 changed lines per slice. Whole-file deletions of tests for deleted code do not count (S2's three restack test files); hand-edited lines do.

## Known flaky

None named.

## Environment

- No Linux runner on this machine: anything whose bar is CI's OS names substitute evidence at Gate 1.
- Host writes only against a fake `gh` or a scratch bare remote; nothing in this run edits a PR on HazzardRust/pilot.
- Auto mode refused a deletion in `deck/closing-report.mjs` last run when no signed plan stood behind it. This run's signed plan is that authority. A refused edit is recorded and handed back, never retried or routed around.
- A subagent ending its turn to wait is forced by Claude Code to hand back; until S7 lands, its report comes on the next wake.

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

- Slice: `feat(no-main-cut): S<n> <title>`, the title lower-case first.
- Fix round: `fix(no-main-cut): <what>`.
- Feature PR: `feat(no-main-cut): No main-cut leftovers`.
