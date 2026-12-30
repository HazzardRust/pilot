---
status: proposed
date: 2026-12-30
tags: [deck, self-right, lander, explorer, usage-limit]
supersedes: []
superseded_by: []
paths: [deck/agent-ending.mjs, deck/headless-start.mjs, deck/right-agents.mjs, deck/lander.mjs, deck/explorer-summons.mjs, deck/view/ticket-marks.mjs]
---
# The deck's own agents wait out the usage limit

We decided that the deck keeps what each agent it starts prints, in a file, and reads there whether the Claude usage limit refused it. A refusal is no failed try: the deck starts none of its own agents for 15 minutes, says so, and tries again.

## Context

The deck starts three kinds of agent: the self-right's, the lander (ADR 0285) and the steps explorer (ADR 0300). It discarded their output. In December 2026 the 5-hour limit refused one before its first turn, and three refusals stopped a self-right (ADR 0301) as three failed tries. A lander did the same in 34 seconds.

## Decision

- One file per agent, under the deck's own store folder, deleted 7 days after its last write. It outlives a deck restart.
- Only the exact fields of `claude`'s JSON result mean the limit. Any other ending counts as a failure.
- One wait for the whole deck, dated by the file's time, since the limit is the account's.
- The deck stays up during the wait, though it is idle.

## Rejected

- A pipe: it closes with the deck.
- The agent's transcript: a private file format.
- The deck's own usage figure: it read 10% four minutes before a refusal.
- Longer waits with no reason read: a broken agent would be reported hours late.

## Consequences

An agent's last reply stays on disk for a week. On Windows the file is only as private as the store folder: under the user's profile, that is the user's account, SYSTEM and administrators. If `claude` renames its fields, refusals count as failures again. How it reports the weekly limit is not known.
