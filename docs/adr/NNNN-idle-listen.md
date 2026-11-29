---
status: proposed
date: 2026-11-29
tags: [deck, wait, handoff, hooks, idle]
supersedes: []
superseded_by: []
paths: [deck/listen-idle.mjs, deck/server-routes.mjs, deck/wait.mjs, deck/run-look.mjs, deck/run-claim.mjs, hooks/handoff-mod.mjs, hooks/stop-gate.js, scripts/handoff.mjs, docs/design/idle-listen/architecture.md]
---
# An idle pilot keeps listening an hour, then lets go and is woken by the deck

We decided that an idle repository's pilot keeps one `pilot wait` up until a let-go time the daemon computes once, then lets its context go with a clear and no submit, and that the first reply its wait would have heard wakes a fresh context through the existing hand-off.

## Context

After a landing, with no run live, nothing asked the pilot to restart `pilot wait` (it exits on a reply or after 50 minutes): the restart was prose in `agents/pilot.md`, scoped to an unanswered item or a live run. A chat message then sat unanswered until the user typed in the terminal. A session cannot be ended from the hand-off mod (`$.command.run({ command: 'exit' })` is refused, ADR 0183 A8), and the deck starts no session but on a press (ADR 0039, 0050).

## Decision

- **L1** Let go is a clear with no submit; exit is refused by the host (ADR 0183 A8).
- **L2** One idle rule, served by the daemon: `listenIdleOf` (`deck/listen-idle.mjs`) sits behind `GET /api/record`'s `idle`, `{ idle, since, letGoAt, limitMinutes }`, and the wait, the Stop gate, `pilot handoff` and the look read it, so every client reads one `letGoAt` and none computes its own. Idle is no live ticket and no live co-pilot in the repository. A pilot wait's deadline is the sooner of its timeout and `letGoAt`, where it prints `LET GO after <n> idle minutes: run pilot handoff --idle` and exits 0.
- **L3** The idle clock is repository activity, not turns: the newest `postedAt`, `repliedAt` or `resolvedAt` over the repository's items, plus the idle limit. A wait ends a turn every 50 minutes, so a turn clock would never reach the hour. The limit is 60 minutes, the prompt-cache hour, or `PILOT_IDLE_MINUTES` (a positive integer) in the daemon's environment.
- **L4** The idle mark is a stamp, `claims/idle-<id>.stamp` (`deck/run-claim.mjs`), beside `posted-<pid>`, not an item field, since `deck/items.mjs` sits at its facade bar.
- **L5** A wake is the existing hand-off: the look's `wake` claims `wake-<id>` once and deletes the idle stamp, then the mod clears, the lane picks up, and the fixed prompt is submitted. The reply is left untaken for the fresh context's own wait; its text never goes into a prompt (ADR 0183 A4).
- **L6** The mod polls for a wake only while let go and not busy, every 30 s through `$.clock.every`, and stops on a wake, a typed turn or a closed hand-off.
- **L7** A typed prompt ends the let-go: the look resolves the idle hand-off and the pilot starts plain.
- **L8** The Stop gate's idle hold re-reads once after 3 s before it blocks, so a background wait started in the same turn has parked.
- **L9** `pilot handoff --idle` refuses while a run is live or before the let-go time; it needs no run record.

## Rejected

- Exiting the session at the let-go time: the host refuses it.
- Each client computing idle and the let-go time: the duplication `lanes.mjs` removed for the lane refusal.
- A turn-based idle clock: a wait's own exit resets it every 50 minutes.
- An item field for the idle mark: `deck/items.mjs` is at its facade bar.
- Submitting the waking reply's text: deck text in a prompt.
- A long-poll look through `$.process.run`: its host timeout is unproven.
- The deck opening a window on a wake (`/start-session`): a process start on a deck event, not a press (ADR 0050).

## Consequences

- The let-go time is on every `/api/record` answer, so later slices (the Stop gate's hold, `pilot handoff --idle`, the mod's wake) read one spelling.
- An open pilot-posted item does not extend listening past the hour (A2): its thread rides in the idle hand-off, and a reply on it wakes a fresh context at the cost of about 90 s.
- A terminal the user closed stays down until Start is pressed (A1).
