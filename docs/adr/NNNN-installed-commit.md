---
status: proposed
date: 2026-12-23
tags: [deck, version, install, status]
supersedes: []
superseded_by: []
paths: [deck/version.mjs, deck/health.mjs, deck/probe.mjs, deck/status-command.mjs, deck/doctor.mjs, docs/design/installed-commit/architecture.md]
---
# The installed commit comes from Claude Code's install record, and a deck reads it once at start

We decided that the commit shown beside the plugin's version is the `gitCommitSha` that Claude Code's
`installed_plugins.json` holds for this plugin root, and that a deck reads it once, when it starts. Run
`installed-commit`, `docs/design/installed-commit/architecture.md`.

## Context

The version comes only from `package.json`, so two installs can both read 0.9.20 and hold different code. An installed
copy has no `.git`, so it cannot name its own commit. The deck outlives an install, so the running code can also be
older than the installed code at the same version.

## Decision

- **A1** `installedCommit(root)` finds the record's entries whose `installPath` is this root and returns their commit.
- It returns null, shown as `commit unknown`, when there is no readable record, no entry for the root (a checkout), a
  value that is not 40 lowercase hex, or two entries that disagree. It never throws, because every deck process runs it
  on import.
- **A2** `PLUGIN_COMMIT` is a constant beside `PLUGIN_VERSION`. The health answer serves that constant, so after a
  reinstall `pilot status` shows the running deck's commit beside the installed one.

## Alternatives rejected

- Stamping the commit into a tracked file: a commit cannot contain its own id.
- Reading the marketplace clone's HEAD: it moves ahead of the install.
- Reading the record on each health request: it would show the new commit while the old code still runs, which is the
  fault being fixed.

## Consequences

- The record is Claude Code's own file and may change shape. The line then reads `commit unknown`; nothing fails.
- The commit says what was installed, not that no file was edited since.
