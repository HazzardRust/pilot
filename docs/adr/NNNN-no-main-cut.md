---
status: proposed
date: 2026-11-29
tags: [git, landing, pr, worktrees, cli]
supersedes: []
superseded_by: []
paths: [scripts/stack.mjs, bin/pilot.mjs, scripts/worktrees.mjs, agents/pilot.md, agents/pilot-lander.md, docs/OPERATING.md, docs/design/no-main-cut/architecture.md]
---
# The code that served main-cut runs goes, and old main-cut records still land

We decided that `pilot restack` is deleted whole, that stored run records with base `main` still read and land with no migration, that a merged branch is known by git's ancestry rather than a record field, and that prune claims a run's trees by their real names. This amends ADR 0231's Consequences, which left restack and the main-only paths for this follow-up, and ADR 0226, whose prune missed the `feat/<slug>-*` trees.

## Context

ADR 0231 made the release PR main's only path, so no new run is cut from main. It left the code that served main-cut runs in place for a follow-up ticket: `pilot restack` (its retarget, its squash rebase and its merge-forward, about 170 lines and three test files), `prBase`'s main arm, closing-report's feature line and lineage's main path. A stored record with base `main` still exists, and ADR 0231 L3 promised it would land. Separately, ADR 0226's `runTrees` claimed an untagged tree by `isRunBranch` or `namedFor`, neither of which names a `feat/<slug>-s<n>` slice tree, so a landed prune left them behind.

## Decision

- **L2** `pilot restack` is deleted whole, not trimmed. Its retarget is done by the status write's `prBase`, its squash rebase served main PRs only, and a chain's merge-forward is a plain `git merge` in a fix brief.
- **L3** No migration (ADR 0231 L3): `RUN_BASE`, `baseOf`'s main arm and `retargetOwn` stay, so a main-cut record reads and lands, ending on `main gets pilot: #<n>`.
- **L4** The merged-branch guard is git's ancestry (`merge-base --is-ancestor`), not a record field: the record can lag a landing, and `finished` is set on an abandon too.
- **L5** Prune claims a run's real tree names by name (`namedFor`, the strict rule), not by widening `isRunBranch`, which ADR 0225 kept narrow so `pilot branches prune` deletes no remote `feat/<slug>-s<n>`.

## Rejected

- A retarget-only restack: a second writer of a PR's base beside the status write.
- Rewriting stored records to the pilot branch: a migration of the user's records for a path no new run takes.
- `record.finished` or `report.featurePr.state` as the merged-branch guard: both can lag or lie about a landing.
- Widening `isRunBranch` to `feat/<slug>-*`: `pilot branches prune` would then delete those remote branches.

## Consequences

`pilot restack` is an unknown command; a user who ran it by habit on a chain merges the lower `feat/<N>` with `git merge` instead. Nothing moves a PR's base but the status write and the landing. An old main-cut record still integrates and lands. Reverting this feature restores restack; no record or PR is rewritten.
