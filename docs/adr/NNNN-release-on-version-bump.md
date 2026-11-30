---
status: proposed
date: 2026-11-30
tags: [release, rune, ci, workflow]
supersedes: []
superseded_by: []
paths: [scripts/rune-pin.mjs, .github/workflows/rune-release.yml, deck/rune/release.json, docs/design/release-on-version-bump/architecture.md]
---
# A version bump on the pilot branch releases the Rune deck, every decision one tested plan

We decided that a push to the pilot branch whose `plugin.json` version has no published release builds the three Rune binaries, publishes `v<version>` and commits its pin there, and that every decision about what a run of `Rune release` does is made by one tested function, `releasePlan`, whose outputs the workflow only executes.

## Context

Releasing the Rune deck was a manual `workflow_dispatch` (ADR 0224 A7). The user asked for the executables to be built and released automatically when the version is bumped. Which run may build, publish, mark a prerelease or commit the pin lived in bash and in four `if:` expressions of `.github/workflows/rune-release.yml`, which no test reaches. `main` is protected by a ruleset with a required check and no bypass actor; the pilot branch is not.

## Decision

- **L1** Every trigger decision is `releasePlan`'s (`scripts/rune-pin.mjs`, CLI `rune-pin.mjs plan`); the workflow's first job, `plan` (`contents: read`), prints it, and `build`, `pin` and `publish` only read its outputs.
- **L2** The rule is "unreleased", not "changed": build when no published `v<version>` exists; the push trigger is narrowed by `paths: [.claude-plugin/plugin.json, .github/workflows/rune-release.yml]`.
- **L3** On push, publish only from the pilot branch (`releasePlan` compares the ref to the owner's); dispatch keeps today's any-branch path as the manual fallback; a pull_request never writes.
- **L4** A pin push rejected because the branch moved fetches, rebases the one pin commit and pushes once more, only if `plugin.json` at the new tip still names the version.
- **L5** After the pin push the publish job dispatches `gate.yml` on that branch; the publish job alone gains `actions: write`.
- **L6** Before `gh release create`, the publish job deletes any draft named `v<version>`.
- **L7** ADR 0224's L1, L5, L6, L7, A1, A8 and A9 stand unchanged; its A7 (manual dispatch) is superseded by the user's ask.

## Rejected

- More bash and `if:` expressions: no test reaches them.
- Diffing the `before` and `after` versions of a push: a failed release is lost, and `before` is all zeros on a new branch.
- `branches: ['*-pilot']` alone: any such branch would publish.
- Failing a pin push the branch moved under and waiting: under L2's paths filter no later push would retry.
- Leaving the pin commit unchecked: the release PR stays blocked and `pilot base` reads "CI pending".
- Refusing on a leftover draft: a cancelled run would need a human.
- Firing on `main` with GitHub Actions as a ruleset bypass actor: a workflow token could push to `main` without a PR or the gate.

## Consequences

- A change to what a run does is a change to `releasePlan` and its tests; a YAML `if:` reads a plan output as the string `'true'`, and only a real run proves that reading.
- `main` lacks the prebuilt deck until the user merges the release PR that carries the pin.
- The first real release fires when this feature lands on the pilot branch, not before Gate 2.
