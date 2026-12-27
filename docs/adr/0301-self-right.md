---
status: proposed
date: 2026-12-22
tags: [deck, ci, gate2, landing, crew, analysts]
supersedes: [0168]
superseded_by: []
paths: [deck/rights.mjs, deck/right-agents.mjs, deck/self-righter.mjs, scripts/self-right.mjs, scripts/self-right-bar.mjs, scripts/self-right-land.mjs, scripts/self-right-scan.mjs, agents/pilot-self-righter.md, agents/pilot-self-right-reader.md, rules/vertical-execution.md, docs/design/self-right/architecture.md]
---
# Small breaks fix themselves without a Sign off, and the short path ends

We decided that a small break, red CI on a branch no crew holds or a confirmed cause from the problem analyst, is fixed
by one restricted agent the deck starts, and lands on the pilot branch with no question, gate or Sign off. This
supersedes ADR 0168: a ticket of 1 or 2 slices takes the full run. It amends the Gate 2 rule in
`rules/vertical-execution.md`: every ticket still has a Gate 2, and a self-right, which is not a ticket, does not. Main
still changes only by the main PR the user merges. Run `self-right`, `docs/design/self-right/architecture.md`.

## Context

A small repair paid for a plan, a run and a Sign off, and red CI on the pilot branch belonged to nobody: 4 of 6 failed
runs between 13 and 22 December were on it. The user asked for an automatic path with no confirmation.

## Decision

- What stands in for the Sign off, all checked by a command and not by the fixing agent: the diff is inside a bar (100
  lines in 5 files outside tests, 200 lines of tests, no protected path), a second agent that did not write it passed
  it, CI is green on that exact commit, and the tests pass on the merge.
- The agent has no open shell: file tools confined to its worktree and one command, `pilot self-right work`.
- Past the bar, or after 3 red tries, nothing lands and the case goes to the opportunity analyst.
- Pausing the deck stops it. A scratch deck runs it only when told to.

## Consequences

- A wrong fix that passes every check is on the pilot branch unseen until the closing line or the release is read. Each
  fix is one commit to revert.
- Running the tests runs code the agent wrote, as the user. That gap is the lander's too, and is not closed here.
- Small tickets cost more agents than under 0168. How much more was not measured.
- The bar's numbers rest on 2 past fixes. They live in `BAR` in `scripts/self-right-bar.mjs`.
