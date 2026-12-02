---
status: proposed
date: 2026-12-02
tags: [evidence-runner, coverage, mutation, fundamentalist, run-record]
supersedes: []
superseded_by: []
paths: [scripts/evidence.mjs, scripts/diff-coverage.mjs, scripts/gate.mjs, bin/pilot.mjs, docs/design/fundamentalist-evidence/architecture.md]
---
# The fundamentalist's Node evidence is one plugin command, and its work is recorded

We decided that Node diff coverage and diff mutation come from one deterministic plugin command, `pilot evidence`,
run in a throwaway worktree it creates, installs and removes, and that the run record carries the principles review
and each finding as an object.

## Context

127 friction rows across `docs/design/*/run.json` record the evidence runner's coverage and mutation cells as
"not run": the runner returned after the fundamentalist handed back, Stryker's whole-file mutants passed the 900 s
command cap, its sandbox dry run was red, the classifier refused its `npx --yes` fetch, and the coverage cell's
`$TEST` regex refused the gate while the full suite ran red under load
(`docs/design/fundamentalist-evidence/architecture.md` §3).

## Decision

- **L2** Coverage and mutation for Node are one command, `pilot evidence --dir --base --out`. It fetches nothing
  beyond the lockfile's `npm ci --ignore-scripts`, runs under a scratch HOME, writes its result to `--out` with a last
  line `evidence: done`, and never runs in `--dir`: git only adds and removes the throwaway worktree through it.
- **L3** Each selected test file runs through the project's own `npm test -- <file>`, one process per file with its
  own `NODE_V8_COVERAGE` dir, up to four at a time. Its exit status is the baseline; its dir attributes each changed
  line to the files that ran it (`coveredBy`), grandchild processes included. The gate treats named test files as a
  selected run: no gate slot, cargo deferred.
- **L4** A mutant is checked with `node --check` first; one that fails is unviable and not counted. A survivor is a
  mutant every covering green file passed; a 60 s timeout is counted apart.
- **L5** `findings` are objects `{source, decision: kept|dropped, what, fixed?, notFixed?}`; `principles` is
  `{ran: true, at, report}` or `{ran: false, why}`, the report stored last in the record and mirrored to
  `principles.md`, never into `run.json` or session start.

## Alternatives rejected

- Tuning Stryker: still meets the classifier, the sandbox dry run and the 900 s cap.
- A bare `node --test <file>`: loses the gate's environment (`PILOT_BRANCH`; 399 reds in landed-pr-closed).
- A command string from an agent: needs the `$TEST` regex that refused real repositories.
- The full suite for coverage (A5): red under load and about 35 min.

## Consequences

- Coverage uses the gate's selection, so a line reached only by an unselected test reads uncovered (A5).
- Budgets bound the run (A8): coverage 20 min, mutation 10 min, 60 s a mutant; past one, the output names what was left.
- The evidence runner keeps the other stacks and the complexity, duplication, dead-code and dependency checks (L6).
