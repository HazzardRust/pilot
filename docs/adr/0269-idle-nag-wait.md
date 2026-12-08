---
status: proposed
date: 2026-12-07
tags: [deck, tickets, lanes, co-pilot, gate]
supersedes: []
superseded_by: []
paths: [deck/agents.mjs, deck/server-routes.mjs, scripts/crew-hold.mjs, scripts/integrate.mjs, scripts/checks-cli.mjs, docs/design/idle-nag-wait/architecture.md]
---
# A running gate or CI wait holds the crew seen

We decided that while a test gate (`runTests`: `pilot integrate`, `pilot test`, `pilot sync`) or a `pilot checks --wait`
runs in a repository, the deck counts that repository's yellow crew as seen, through a gate hold: one
`POST /api/crew-hold` request a holder child keeps open. The idle clock starts again when the request closes, at most
60 minutes after it opened. ADR 0193 L5 stands, and this ADR does not amend it.

## Context

ADR 0193 reads a held yellow ticket idle 20 minutes after its crew was last seen, and the crew is seen only by its tool
calls (ADR 0193 L5) or a co-pilot grant (ADR 0259). A pilot or co-pilot waiting on CI or on an integrate gate runs the
command in the background and makes no tool call meanwhile, so the deck nagged it as idle on real work: from 2026-11-26
to 2026-12-04, 17 of 25 "Not idle" answers cited a CI wait or a running gate.

## Decision

- **L1**: a gate hold is an HTTP request the holder keeps open, behind the deck's bearer; the deck releases it on the
  request's `close`, so the death of the holder or of the command that started it ends the hold at once. Rejected:
  periodic beats, which cannot run inside `runTests`' `spawnSync`; a lease with an expiry, which counts a killed command
  as busy until it runs out.
- **L2**: the holder is a child process (`node scripts/crew-hold.mjs --hold <cwd>`), spawned unreferenced with its stdin
  piped from the command, and it exits when that stdin ends. Rejected: an in-process request, which never connects
  before `spawnSync` returns.
- **L3**: `crewSeenAt(repo)` is the later of the last moment the crew was seen and, for each open hold, now up to its
  start plus `CREW_HOLD_MAX_MS` (60 min); a release sees the crew at that capped moment and tells the deck, so the idle
  timer re-arms from it. A hung gate is nagged once its cap and 20 minutes have passed.
- **L5**: fail-open: no deck, a refusal or a restart ends the holder silently, and neither command's output nor exit
  changes.

ADR 0193 L5 stands because a gate hold is observed, not declared: it counts only while a live process holds its request
open, it is never written to the store, and nothing an agent says or sets can make the deck see a crew. It is a third
observed source of the one crew-seen moment, beside the heartbeat and the grant, as ADR 0259 added grants without
amending ADR 0193.

## Consequences

- No idle nag fires while CI or a gate runs in the repository, whichever ticket the gate is for (the hold is per
  repository, the grain heartbeats use).
- A command that ends, or is killed, is nagged 20 minutes later if nobody picks the ticket up.
- Holds live in the deck's memory: a deck restart drops them, and their holders exit.
