---
status: proposed
date: 2026-12-03
tags: [deck, crew, speed]
supersedes: []
superseded_by: []
paths: [deck/agents.mjs, scripts/bench-deck.mjs, docs/design/wait-notices/architecture.md]
---
# The roster keeps a waiting agent, and a re-polled wait sends no notice

We decided that roster liveness has a window of its own, `ROSTER_WINDOW_MS` (150 s, `MAX_POLL_MS` plus 30 s), while `LIVE_WINDOW_MS` stays at 90 s for `quietAt` and the idle rules; and that the last release of a held wait is announced `RELEASE_GRACE_MS` (10 s) late, cancelled by a re-hold inside the grace. This amends ADR 0024, whose 90 s window was both the roster's and the idle rules', and its rule (deck-workspace L9) that the pages are told when membership changes: a membership change inside a wait's re-poll gap is no longer told.

## Context

An agent waiting on the deck calls a tool about every 2 minutes, one `deck_wait` round, so under the 90 s window it left the roster and rejoined every round. Each `deck_wait` holds its kind and releases it on return, and the next poll re-holds it a second later, so each round sent a `wait-release` and a `wait-hold`. Every one of those notices makes every open page refetch. Five agents waiting for 4 minutes sent about 20 roster notices and sixteen polls 32 hold notices.

## Decision

- **L1** `isLive` and the sweep's timer read `ROSTER_WINDOW_MS`. `quietAt` and every idle rule keep `LIVE_WINDOW_MS`, unchanged.
- **L2** The last release deletes the hold at once, so `holdsWait`, `heldWaits` and `quietAt` see it with no lag, and parks the key with its first `since` and one unreferenced timer. The timer announces `wait-release` after the grace. A re-hold inside the grace clears the timer, takes the first `since` back and announces nothing. `forgetAgents` clears every grace timer.
- **L3** Each release a hold returns is good once, so a second call cannot take a later hold's count down.
- **L4** `scripts/bench-deck.mjs --crew` measures both counts off the daemon's `/api/health` notice tally on a scratch daemon.

## Alternatives considered

- **Raising `LIVE_WINDOW_MS` to 150 s**: rejected. It moves every idle rule by 60 s.
- **Keeping the kind held through the grace**: rejected. It moves `quietAt` by up to 10 s.
- **A daemon-wide notice throttle**: rejected. It delays every notice, writes included, and failed in the problem analysis.

## Consequences

- A killed agent stays on the roster up to 150 s, and a crew agent reads `working` on the pilot state line up to 60 s longer.
- A page learns of a real last release 10 s late; an unrelated refetch inside the grace already drops `listening`.
- A tool call gap longer than 150 s still leaves and rejoins the roster.
