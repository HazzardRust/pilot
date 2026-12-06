---
status: proposed
date: 2026-12-05
tags: [deck, tickets, lanes, co-pilot]
supersedes: []
superseded_by: []
paths: [deck/agents.mjs, deck/server-tools.mjs, deck/store-tickets.mjs, deck/server-wait.mjs, docs/design/idle-nag-grant/architecture.md]
---
# A co-pilot grant counts as the crew seen, and the idle nag stamps its own time

We decided that a successful `deck_ticket co-pilot` grant counts as the yellow crew being seen in its repository at the
grant moment, and that a ticket's `idleNoted` holds the time its idle nag went out, an episode counting as noted while
`idleNoted >= crewSeenAt`. This amends ADR 0193 L7, which stamped `idleNoted` with the crew-seen moment.

## Context

ADR 0193 reads a held yellow ticket idle 20 minutes after the crew was last seen, and the crew-seen moment
(`crewSeenAt`) was only the yellow crew's last heartbeat. That is often hours old when the pilot grants the next ticket,
so the idle wake fired within seconds of the grant. From 2026-11-26 to 2026-12-04, 31 of 51 idle nags came within
5 minutes of a grant (`docs/design/idle-nag-grant/recount.mjs`), and the pilot was woken to answer "Not idle".

## Decision

- **L3**: the grant resets the in-memory crew-seen moment: `noteGrant(repo)` in `deck/agents.mjs`, called from both
  grant paths of `deck/server-tools.mjs` after `setCoPilot(id, true)` succeeds, so a refused grant moves nothing and a
  re-grant opens a new episode. `crewSeenAt(repo)` is the later of the last yellow-crew heartbeat and the last grant.
  Rejected: `max(crewSeenAt, coPilots[repo].at)` inside `idleYellowOf`, which changes three callers' signatures for
  nothing a restart does not already give; a reset inside `setCoPilot`, which makes the store write reach into the roster.
- **L4** (amends ADR 0193 L7): the wake is still one deck line per idle episode, but `idleNoted` is stamped with the
  nag's own time (`Date.now()`, epoch ms), and `noteIdle` and `armIdle` treat an episode as noted while
  `idleNoted >= crewSeenAt`. Rejected: an ISO string, which changes the type the stoppers recount reads.

## Consequences

- A granted co-pilot gets its full 20 minutes; one that never starts is still named 20 minutes after its grant.
- Stamps written before this change hold the crew moment they noted, which satisfies `>=` for their own episode, so
  no ticket re-nags at the deploy and no migration is needed.
- The crew-seen moment stays in memory: a restart reads the daemon's start, as before.
- The pilot's own CI and integrate waits still read idle (ADR 0193 L5); that cause is a follow-on ticket.
