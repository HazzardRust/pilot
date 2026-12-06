---
status: proposed
date: 2026-12-07
tags: [land, sync, lander]
supersedes: []
superseded_by: []
paths: [scripts/land.mjs, scripts/sync.mjs, agents/pilot-lander.md, bin/pilot.mjs, docs/OPERATING.md, docs/design/land-pulls-main/architecture.md]
---
# A landing merges main into the pilot branch first

We decided that `pilot land` merges origin's default branch into the pilot branch before it merges the feature,
through `sync`, so a feature never lands on a pilot branch that conflicts with main. This amends ADR 0167's
"`pilot land` runs no sync" line, and its restatements in ADR 0083's and ADR 0161's amendments.

## Context

Main reached the pilot branch only through `pilot sync`, at a ticket's take or by hand (ADR 0167). When main moved
after that (a hotfix, another device's release), a feature landed cleanly on the pilot branch and still conflicted
with main, and the conflict surfaced at the release PR, where the user untangled it. The user asked for the pilot
branch to pull from main during landing, and pressed "Merge in the landing" on `itm_72ce83927e8d` over a landing
that only refused and named `pilot sync`. `docs/design/land-pulls-main/architecture.md` §1-§3 has the record.

## Decision

- **The main step** (A1-A3). After the chain guard, the checks gate and the CI proof, and before the record commit or
  any push of the feature, `land` calls `sync` on the view it already fetched. Main already an ancestor of the pilot
  branch, or a merge that changes no file, is the landing as before: no line, merge, test run or push.
- **A main conflict stops the landing, pushing nothing** (A7). Exit 3, `NOT landed: main@<sha7> conflicts with
  <pilot> in <paths>; the lander resolves in <checkout>-sync`, the same kept dir a take's sync uses, so the deck's
  parse and `Land again` are unchanged. The lander resolves and commits there, and landing again resumes it.
- **Main merged, then the feature fails** (A2). The pilot branch keeps main, as a take's sync would; the output says
  the `synced` line above `NOT landed`.
- **A rejected push of the main merge refuses the landing** (A4): `NOT landed: <pilot> moved during the main step;
  run pilot land again`. No retry loop.

## Considered options

- *The landing refuses and names `pilot sync`*: no second test run or push, but every main move becomes a manual
  step the user takes before landing. The user chose the merge.
- *One worktree merging main and the feature under one suite and one push*: one run, but `mergeIntoPilot` and
  `resume` would handle two sources, and the deck's kept-dir path would change (A2).

## Consequences

- When main moved, a landing runs a second, selected test run and a second pilot push.
- A main conflict blocks a landing that would have landed before; the lander resolves it at the landing.
- The release PR from the pilot branch to main stays free of conflicts a landing could have seen.
