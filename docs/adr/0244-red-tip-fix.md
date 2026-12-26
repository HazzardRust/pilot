---
status: superseded
date: 2026-12-03
tags: [ci, integrate, gate1, red-tip-fix]
supersedes: []
superseded_by: [NNNN]
paths: [scripts/fix-proof.mjs, scripts/integrate.mjs, deck/lineage.mjs, docs/design/red-tip-fix/architecture.md]
---
# A red feature tip takes only a proved fix

We decided that `pilot integrate` lands a slice on a red feature tip only by a **Fix proof**: a `Fixes: <check>: <test file>` trailer naming a failed check and a test file that integrate itself runs red at the tip and green on the merge; and that a gate1 is refused until its sha's tree has a green local test run. This amends ADR 0201 L4 and keeps L11.

## Context

ADR 0201 L4 made integrate refuse every slice on a red tip, the fix included, so a stuck run was freed only by a push outside the gate: three times on one day (fundamentalist-evidence 0e07ed7, opportunity-analyst S6, deck-store-speed's plan commit).

## Decision

- **L2** One named test red at the tip, green on the merge (the user, itm_40bfc33af389). The claim alone proves nothing.
- **L3** The Proof test is posix-relative, has no `..` and no leading `-`, matches `TEST_GLOB`, is tracked at the tip, and runs as `node --test -- <file>` by argv, no shell.
- **L4** The check must be among the tip's failed checks.
- **L5** The slice must not change the Proof test.
- **L6** The tip run has the tip's dependencies installed.
- **L7** No check is ignored: the tip stays red until the host re-reads it (ADR 0201 L11).
- **L8** The deck refuses a gate1 whose sha's tree has no green ledger row since the run base; the architect runs `pilot test --since <remote>/<base>` before pushing.
- **L9** No test command at the sha, or no ledger inside the suite: the gate1 passes.

## Alternatives rejected

- The full suite red then green: any runner, ~24 min per fix (L2).
- The repository's test command with the file appended: shell text from argv, ADR 0110 (L3).
- Allowing a slice to edit its own Proof test with a note (L5).
- Pushing the plan through `pilot integrate`: no run.json at Gate 1, so a chained feat would take the pilot branch (L8).

## Consequences

- A one-OS failure that passes locally, and a job cancelled for want of a runner, still need a host rerun.
- Repositories whose tests are not `node --test` have no fix path yet.
