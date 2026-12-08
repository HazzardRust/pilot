---
status: proposed
date: 2026-12-07
tags: [ci, integrate, co-pilot, ci-gate, integrate-linux-leg]
supersedes: []
superseded_by: []
paths: [scripts/checks.mjs, scripts/checks-cli.mjs, agents/pilot-co-pilot.md, agents/pilot.md, docs/design/integrate-linux-leg/architecture.md]
---
# The wait after an integrate reads the Linux leg only

We decided that after each slice is integrated the crew waits on one gate job, `pilot checks <sha7> --wait --leg
ubuntu-latest`, and that the full wait on every leg runs once, on the feature tip. This amends ADR 0201 L10 for the
co-pilot's wait; land and a gate2 still read every leg.

## Context

Each integration waited for all three `gate (<os>)` jobs before the next slice could start. Windows takes 16-19 min,
Linux 4-5. Since that wait arrived (0.9.10, 2026-11-21) the median gap between a feature's slice integrations went
from 9.8-11.2 min to 23.0 min (problem analysis itm_3b13c5738c96).

## Decision

- **L1** `checksAt({ host, sha, leg })` takes an optional leg; with one, only the check named `gate (<leg>)` counts,
  and the verdict carries the leg. The leg is matched in-process after the read and is never a host CLI argument.
- **L2** A verdict read with a leg prints the leg line, `checks <state> at <sha7> on <leg>[: <names>]`. It is outside
  `parseCheckLine`'s grammar, so a gate2 refuses it with no change to gate2.
- **L3** The leg is `ubuntu-latest`: it is in both matrix branches of `gate.yml` and the fastest.
- **L4** `--leg` takes `^[a-z0-9][a-z0-9.-]{0,39}$`; anything else, a missing value or a second `--leg` is usage,
  exit 2, before any git or host call. A leg not yet registered on a sha with CI configured is waited on as none.
- **L5** Integrate's tip read and land's `checksGate` stay all-leg (ADR 0201 L4): a red on any leg still refuses the
  next integrate and the landing.

## Considered and rejected

- Filtering in the CLI only: the line would look like a full green and a gate2 would need a rule naming legs (L1, L2).
- A leg-aware integrate or land: weakens *a red never lands* (L5).
- Waiting on the slowest leg: saves nothing (L3).

## Consequences

- A platform-only red on an intermediate integrate shows at the next integrate's tip read, or at the full wait on
  the feature tip, rather than before the next slice starts.
- A runner label GitHub renames away from `gate (<os>)` reads as none and the leg wait runs to its bound; the full
  wait still reads it.
