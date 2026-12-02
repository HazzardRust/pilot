---
status: proposed
date: 2026-12-02
tags: [deck, wait, idle]
supersedes: []
superseded_by: []
paths: [deck/listen-idle.mjs, docs/design/idle-session-start/architecture.md]
---
# A session's start is activity on the idle clock

We decided that a session registering in a repository counts as activity on that repository's idle clock, so a fresh pilot session in a long-idle repository listens a full idle limit before it lets go. This amends ADR 0234 L3 and keeps its L2.

## Context

ADR 0234 L3 set the idle clock to the newest `postedAt`, `repliedAt` or `resolvedAt` over the repository's items. It had no term for a session that has just started. On 2026-12-02 two pilot sessions opened at 04:21 and 04:23 in repositories whose newest items were 66 and 81 minutes old, and each session's first `pilot wait` printed `LET GO` at once. The hand-off mod then cleared each terminal within three minutes of the user opening it.

Every session's deck client already registers a run (`POST /api/runs`) when it joins, and `newRun` stamps `startedAt` from the daemon's clock. That stamp lives in `deck.json`, so it survives a deck restart. A rejoin with the same session key keeps it.

## Decision

- **L1** `since` is the newest of the repository's item stamps and the newest `startedAt` over its stored runs; an unreadable `startedAt`, or another repository's run, moves nothing. `listenIdleOf` takes the runs as `runs`, and `idleRecordOf` passes `listStoredRuns()`. The rule is still the one rule the daemon serves on `GET /api/record` (ADR 0234 L2), so the wait, the Stop gate, `pilot handoff --idle` and the look follow it with no edit.
- **L2** Every run of the repository the store lists (`listStoredRuns`) counts, live or not, so the rule stays pure with no pid probe per request. A dead session's start is old and moves nothing once its hour has passed. A run dismissed from the page, or stale after two days, is not listed and holds nothing.

## Rejected

- A floor computed by the wait from the session's reported-in stamp: a second idle rule, which ADR 0234 L2 forbids.
- A start stamp written by `/api/started`: a second write path, and the call it rests on is the one that failed on 2026-12-02.
- Only pilot sessions' runs: the run row carries no session kind, and adding one is a client change. Any Claude Code process registering in the repository root defers an idle let-go by at most one limit per start, as posting an item does.

## Consequences

A rejoin or a deck restart keeps the clock, since `startedAt` is kept on both. A new run after a lost `machine.json` starts the clock later, the safe direction. A session whose deck client never joined has no start, and it cannot run a pilot either.
