---
status: proposed
date: 2026-12-26
tags: [ci, gate, integrate, spawns]
supersedes: [0244]
superseded_by: []
paths: [scripts/gate.mjs, scripts/integrate.mjs]
---
# The merge's own tests decide an integrate, and a process count only warns

We decided that `pilot integrate` takes a slice whose merge passes its tests here, whatever the host said of the tip
before it, and that no process count makes a gate red. The landing is unchanged: `pilot land` still refuses a tip whose
host checks are not green.

## Context

One merge ran all 7,394 tests green and was refused for starting 81 processes too many. The next was refused because the
host's Windows check was red on the feature branch for the same count. About 20 minutes went on each. Every slice that
adds tests also had to edit the two ceilings in `scripts/gate.mjs`, and a change to that file runs the whole suite.

## Decision

- **L1** Over `SPAWN_CEILING` or `GIT_CEILING` the gate prints `warning: spawns over <n>` or `warning: git over <n>`, and
  its exit code is the suite's. A leftover process and a home store changed with no live deck stay red.
- **L2** A red host tip refuses no slice. The merge's line ends `; merged over checks red at <sha7>: <names>`. This ends
  ADR 0201 L4's integrate refusal and its L11 for integrate, all of ADR 0244, and ADR 0282's proof forms.
- **L3** A `Fixes:` trailer is still accepted and recorded, and nothing proves it. `pilot.fixproof` is no longer read.
- **L4** ADR 0201's landing gate stands: `checkedTip` in `scripts/land.mjs`, held by `scripts/test/land-checks.test.mjs`.

## Consequences

A feature branch can stay red on the host across several slices, and a check only the host runs is caught at the landing
rather than at the next slice. A creeping process count is seen only by who reads the gate's output.

## Alternatives considered

- Raising the ceilings by hand or at the landing: it keeps a refusal that finds no fault in the code.
- Keeping the Fix proof as an option: 280 lines with nothing left to refuse.
