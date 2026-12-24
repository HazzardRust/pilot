---
status: proposed
date: 2026-12-23
tags: [deck, daemon, worker, speed, git, landing]
supersedes: []
superseded_by: []
paths: [deck/off-main.mjs, deck/off-main-worker.mjs, deck/liveness.mjs, deck/gate-reads.mjs, deck/hold-log.mjs, deck/write-line.mjs, deck/daemon.mjs, deck/landing.mjs, deck/lander.mjs, deck/server-tools.mjs, docs/design/deck-never-blocks/architecture.md]
---
# The daemon's main thread runs no child process, and what is read off it is judged again on it

We decided:

- Any synchronous git, process-list or taskkill call the daemon needs runs on a worker thread of its own (`offMain`), and main awaits the answer. The functions stay synchronous, since the CLI shares them. This extends ADR 0238 from the view to every blocking call.
- Main alone decides and writes. It takes the stored facts before a gate's reads and compares them after; a difference is refused with "post again".
- A state that others queue behind, such as a landing `running`, is stored before the first wait.
- A question that cannot be answered without the list answers the safe way at once (a run is live, a lander is left alone) and is judged when the read lands.
- Two calls stay on main, each under 100 ms and never on a timer. A test over the import graph and a driven daemon fail on any other.

## Context

The deck serves every page from one thread. A process-list read took 0.8 to 2.2 s, a gate1 post about 1.7 s and a gate2 post about 0.6 s, and every page waited behind them. The same calls run in a worker left main's longest delay at 14 to 18 ms.

## Consequences

- Work that used to finish before anything else could happen now has a gap in it. Each such place re-reads the store after its wait.
- After a restart, a session that had ended shows as live for about 2 s.
- After a start, every request with a body waits for the store encoder's warm-up, 2.5 s at most, `deck_read` and `deck_wait` included, and the start's own writes come behind them (`deck/write-line.mjs`). Pages do not wait. After it, each such request, and each step of a landing that follows another, takes a pass of the event loop of its own.
- `callTool` called without the reads makes them in place, so a forgotten read is slow, never a skipped check.
- A hold over 200 ms names itself in `deck.log`, so the next cause is read there and not guessed.

## Rejected

Rewriting each call as asynchronous git: it changes code the CLI shares. A second daemon for git: a process to start, watch and update for work that lasts under 2 s.
