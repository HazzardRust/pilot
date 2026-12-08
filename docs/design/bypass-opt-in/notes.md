# Design notes: bypass-opt-in

- 2026-12-05 `pilot stoppers` over 30 and 7 days (read-only on the live store, ADR 0253). 7-day window: C4 325/377 min, C8 45/5 min. classifier.log by repo and agent: no-verdict dominates for `pilot-co-pilot` (243) and `pilot` (189) in `pilot`.
- Docs reads (code.claude.com/docs/en/permission-modes, settings, sub-agents, hooks), 2026-12-05: bypass via `--permission-mode bypassPermissions`; one-time interactive dialog; deny rules hold in every mode; allow rules have no effect; explicit ask rules still prompt; protected paths allowed; `defaultMode` bypass ignored in project/local settings since 2.1.257; subagents of a bypassed parent run bypassed and their `permissionMode` is ignored; plugin subagents ignore `permissionMode` frontmatter. Not found: whether a PreToolUse hook can deny under bypass (S1's live run can observe `shell-write-guard` once).
- Finding outside scope: `agents/pilot-co-pilot.md` sets `permissionMode: dontAsk`, which Claude Code ignores for plugin subagents (sub-agents doc), so ADR 0088's "for a main session not in auto mode" clause has no effect.
- `claude --version` on this machine: 2.1.337.
