---
status: proposed
date: 2026-12-13
tags: [plugins, settings, models, waits, architect, leaner-runs]
supersedes: []
superseded_by: []
paths: [scripts/plugins.mjs, scripts/plugins-evidence.mjs, scripts/check-slices.mjs, skills/pilot-planning/SKILL.md, skills/vertical-slicing/SKILL.md, agents/pilot-architect.md, agents/pilot-opportunity-analyst.md, rules/orchestration.md, docs/design/leaner-runs/architecture.md]
---
# A plugin is on because a repository declares it

Plugins were enabled where they were installed, at user scope, so every session in every repository loaded all of
them and every crew agent inherited its session's set: on this machine 8 user-scope plugins cost 12.7k tokens and 68
skills per call, none used in this repository (#249). The first cut answered with a run-time deny list, a patch. We
decided on the mechanism instead: a plugin is on because a settings scope declares the need, `pilot plugins` shows
what loads and why, and planning proposes the declaration once per repository. The run also moves security-only
slices to Sonnet (#250), idle waits to 2.5 minutes (#247), and makes plans cite the probe behind each live fact (#245).

## Decision

- **L1** A plugin is on because a scope declares it; the pilot changes no plugin at Start. Rejected: the first cut's
  run-time deny list, a patch (L9).
- **L2** Declarations live in both native scopes: committed `.claude/settings.json` by default,
  `.claude/settings.local.json` for personal or temporary. Rejected: `.claude/pilot.json`, a file only the pilot reads.
- **L3** Evidence is what this repository's sessions used and what is about to be worked on here.
- **L4** The pilot runs the report and posts one proposal when a ticket enters planning, once per repository, only
  while it has no list; the user may run it any time; nothing changes before Yes. Rejected: a proposal on every ticket.
- **L5** Depth is forks.
- **L6** The rules root needs no change: SessionStart's repair refreshes it.
- **L7** The analysts' `pilot wait` counts as an in-turn wait; per-cell wait counts stay (ten waits now bound 25 min).
- **L8** The slug is `leaner-runs`; `cheaper-crew` is the ADR 0150 run's.
- **L9** The principle is in both the architect's and the opportunity analyst's definitions: design the mechanism,
  not the symptom; a plan that only suppresses the symptom is named a patch and offered as the cheaper alternative.
- **L10** The other three jobs (Sonnet on security-only slices, 2.5-minute waits, probed live facts) stay as drawn.
- **L11** Writes go through `claude plugin enable|disable`, never a pilot JSON writer. Rejected: merging settings
  files ourselves, a second owner of Claude Code's format.
- This ADR amends ADR 0150 (A1): the security trigger adds `pilot:security-reviewer`, not Opus, so precision alone
  picks a slice's model; ADR 0150's sentence that a precise slice "does not hit the security trigger (A2)" no longer holds.

## Assumed

- **A1** A slice whose only bar to Sonnet is the security trigger runs on Sonnet: ADR 0150's rejection is amended
  and the `model-security` rule deleted. Rejected: dropping the job.
- **A2** *Superseded by L2*: a keep list in `.claude/pilot.json`.
- **A3** *Superseded by L3*: with no file, keep what the crew names.
- **A4** #250's and #247's revert conditions are revisit triggers here, with no code. Rejected: a `pilot doctor` check.
- **A5** QA runs on this machine with real settings; the 38k bar is measured with the proposal as a `--settings`
  overlay. Rejected: a fixture home, which measures nothing real.
- **A6** Reach is every session, per repository. Rejected: runs only, the patch.
- **A7** No run-time enforcement layer: runs carry what the scopes declare. Trades: heavy runs until the user applies
  a proposal. Rejected: the deny overlay, a patch costing 1 slice.
- **A8** Plugins loading from no settings scope (account-synced, built-in) and claude.ai connectors are found and
  reported with their source; switching them off stays the user's.
- **A9** On Yes the pilot writes repository scopes only, through `claude plugin`; user scope only by the user's own
  `claude plugin disable --scope user` at a terminal, printed in the proposal. Rejected: a pilot user-settings writer,
  even with a backup.
- **A10** Cost is static: skill count (skill folders with a SKILL.md, plus `commands/*.md`) and MCP server count from
  each plugin's installed files, plus the last measured tokens where a probe recorded them. Rejected: one Haiku probe
  per plugin per planning (8 calls a ticket).
- **A11** 30 days of transcripts, tool and skill names only, nothing written: this repository's and its worktrees'
  for used here; all the user's projects for the personal set. Rejected: a usage hook, a broad-matcher hook.
- **A12** "A list exists" means the `enabledPlugins` key is present in the committed `.claude/settings.json`, even as
  `{}`; a local-only list does not count. Rejected: non-empty only, which re-asks a repository that declared none.

## Consequences

- `pilot plugins` reads user, project and local settings, the installed and synced plugin folders and two keys of
  `~/.claude.json`, and writes nothing; an install path outside `~/.claude/plugins` is not read.
- A committed declaration reaches main only through the feature PR the user merges; the pilot never writes user
  settings.
- Built-ins are listed from `~/.claude/plugins/store` and Claude Code's `pluginUsage` record, connectors from
  `claudeAiMcpEverConnected`: both are history Claude Code keeps, so a since-removed built-in or a connector no longer
  connected can still show.

## Revisit when

- **Sonnet slices (#250)**: fix rounds per Sonnet slice rise above those per Opus slice, read from the run records and
  the usage log; then the `model-security` rule returns.
- **2.5-minute waits (#247)**: a `pilot wait-for --timeout 2.5` is seen moved to the background (Claude Code's 180 s
  threshold changed with version or load); then waits return to 2.
