---
status: proposed
date: 2026-12-13
tags: [ci, integrate, fix-proof, gate-tooling]
supersedes: []
superseded_by: []
paths: [scripts/fix-proof.mjs, scripts/integrate.mjs, scripts/checks.mjs, .github/workflows/gate.yml, docs/design/gate-tooling/architecture.md]
---
# A red tip takes a fix on the repository's own runner; the word guard runs first in CI

We decided that a Fix proof may run under the repository's own Proof command (`git config pilot.fixproof`), that a fix may edit its failing test with a review naming it, pass the whole suite, or show its own green CI check, and that CI runs the vocabulary guard before the suite. This amends ADR 0244 L3 (the Proof command and the glob) and L5 (an edited Proof test), and keeps ADR 0201 L11.

## Context

ADR 0244 proved a fix only by one test file under a hard-coded `node --test`. A vitest or Playwright red, a fix inside the failing test, a red only CI holds and a red no single test holds (a spawn ceiling) could be fixed by no slice, and four runs stopped for a hand merge (GitHub #244; land-pulls-main f798732). CI ran the whole suite before reporting a retired word (#251).

## Decision

- **L1** One trailer form, `Fixes: <check>: <proof>`, `<proof>` a test file, `suite` or `ci`; an edited test is detected, not declared.
- **L2** Every proof form lives in `scripts/fix-proof.mjs`; `scripts/integrate.mjs` stays under its 800-line bar.
- **L3** With `pilot.fixproof` set, `**/*.spec.{js,mjs,cjs,ts,mts,cts}` is a Proof test too; `TEST_GLOB` is untouched (amends ADR 0244 L3).
- **L4** Integrate only reads host checks: it starts no CI and makes no host write.
- **L5** A suite proof's merge run is full, never ledger-reused or selected.
- **L6** `pilot checks --leg` with no such job falls back to the commit's whole verdict as a plain Check line.
- **L7** ADR 0201 L11 stands: each form is an experiment or a host read; the review stand-in is the one agent-asserted step, only where no experiment exists (amends ADR 0244 L5).
- **L8** Questions were posted only where the paths forked; the rest stand assumed.
- **L9** `Fixes: <check>: suite` is in: the repository's full test command red at the tip, green on the merge.
- **L10** The Proof command is `git config --local --no-includes pilot.fixproof "<cmd> [{file}]"`, split at whitespace with no quoting, spawned by argv with no shell, the Proof test standing for a `{file}` element or appended; unset, `node --test --`. The path is also bound to `[A-Za-z0-9._/@+-]`, configured or not, and may not start with `-`, `@` or `+`. The config is trusted operator state, the same principal as `pilot.test` and `npm test`. A command that does not start (a Windows `.cmd` shim) is refused naming that.
- **L11** CI reaches a slice tip by the implementer's `gh workflow run <workflow> --ref <slice>`; integrate only reads.
- **L12** #244's Stop-hook successor loop is its own ticket.
- **L13** QA runs scratch fixture repositories, the feature PR's CI run and the f798732 replay.

## Alternatives rejected

- A shell for the Proof command: it puts an agent-supplied path into a command line (L10).
- Deriving the Proof command from `package.json` or `pilot.test`: `npm test -- <f>` here is `gate.mjs <f>`, a silent change to every repository's proof (L10).
- Widening `TEST_GLOB`: it changes `gate.mjs` selection and the spawn census (L3).
- New trailer keys, which every trailer reader would have to learn (L1).
- Integrate dispatching a workflow, or a slice-branch push trigger that charges CI to every slice (L4, L11).

## Consequences

- A vitest repository sets one config line naming `node <cli path>`; `npx` and `npm` shims do not start without a shell.
- A suite fix costs one extra full suite at the tip.
- A slice that edits a CI file to pass its own check is caught by the review line, not by experiment.
