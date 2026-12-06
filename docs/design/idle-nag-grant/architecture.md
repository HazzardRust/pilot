# idle-nag-grant: no idle nag at the moment of a co-pilot grant

Ticket `itm_231c0288e29a` · base `hazzardrust-pilot` (ee9e955f) · ledger row C3 · ADR 0259 (amends ADR 0193 L7)

## Overview

- **What changes**: Handing a ticket to the background build lane now counts as the crew being seen, so the deck waits the full 20 minutes before it calls that ticket idle. The idle stamp on a ticket now records when the nag went out, not when the crew was last seen.
- **Why**: Since 2026-11-26, 31 of 51 idle nags fired within 5 minutes of a grant. The crew-seen time was hours old at that point, so the pilot was woken for nothing ("Not idle: Gate 1 signed a minute ago").
- **What you'll notice**: Fewer idle notices on a ticket that has just been granted. A build that never starts is still reported 20 minutes after its grant.
- **Can it be undone**: Two-way door. The crew-seen time is held in memory, and the stamp stays a number.

## 1. Problem

The pilot grants a signed ticket to the co-pilot lane. The deck's idle rule (`deck/lanes.mjs:42-47`) reads the ticket
idle at `crewSeenAt(repo) + 20 min`. `crewSeenAt` (`deck/agents.mjs:237`) is the repository's last yellow-crew heartbeat,
and it is often hours old by the time of a grant. As a result, the idle wake (`deck/server-wait.mjs:523-546`) fires within
seconds of the grant and the pilot is woken to answer "Not idle". Nobody is waiting on the user here, so the cost is pilot wakes.

## 2. Spec

Agreed with the user (itm_d32015342797, "Accept").

| # | Behaviour | Evidence and bar |
| --- | --- | --- |
| 1 | A `deck_ticket co-pilot` grant counts as the crew being seen in that repository at the grant moment, so the idle wake and the lane's idle refusal come no sooner than 20 min after the grant, re-grants included. | Deck test: crew last seen 3 h before the grant at T. `lanesOf` gives no idle refusal and no `Idle` line at T+20 min-1 ms; one `Idle` line at T+20 min. A release followed by a re-grant gives a new episode the same way. |
| 2 | `idleNoted` holds the nag's time (epoch ms, the same type as today), and an idle episode is still noted only once. | Deck test: `idleNoted === Date.parse(line.repliedAt)` of the `Idle` line. A second `noteIdle` in the same episode is refused, and with no heartbeat there are 0 extra lines over the next 60 min. |
| 3 | practitioner: SRE alert-precision review (count the pages nobody needed, from the raw alert log). After bar: no idle nag comes within 5 min of a grant. Before: 31 of 51 (2026-11-26..12-04). | `node docs/design/idle-nag-grant/recount.mjs <deck.json> <archives…> <handoff-trace.jsonl>` prints the near-grant and total counts and the pilot's answers. QA runs it on today's store and it reproduces 31 of 51; the count over nags after the landing must be 0. |

Line 2 cannot mean "drop the episode key" here. `noteIdle` (`store-tickets.mjs:398`) and `armIdle` (`server-wait.mjs:538`)
both deduplicate on `idleNoted === crewSeenAt`. Stamping the nag time without changing that check would nag every 20 min.
Line 3 restates the draft's "26 of 68 Not idle". Only 8 of the 25 "Not idle" answers since 11-26 follow a grant (A1).

## 3. Findings

- `deck/agents.mjs:233-247`: `crewSeen` is an in-memory map per `repoKey`, bounded by `MAX_AGENTS`. `noteCrew` sets it
  only on a yellow-crew heartbeat (`lane-ticket.mjs:32`: co-pilot crew and QA, not the pilot). When the repository is
  unseen, the value is `startedAt`.
- `deck/server-tools.mjs:555-569`: there are two grant paths, the first grant (after `planDrift`, :559) and a later grant (:566).
  Both call `setCoPilot(id, true)` and then `coPilotStep('granted', id)`. `noteActive` from agents.mjs is already
  called in this file, which is the precedent for a roster note at the tool layer.
- `deck/store-runs.mjs:361-388` `setCoPilot`: stores `coPilots[repoKey] = { ticket, live, at }`. Its only non-test
  caller is server-tools.
- `deck/store-tickets.mjs:385-404` `noteIdle(ticketId, crewSeenAt)`: refuses unless the ticket is due and
  `idleNoted !== crewSeenAt`, then stamps `idleNoted = crewSeenAt`.
- `deck/server-wait.mjs:523-546` `armIdle`: is re-armed on every change (`armHandoffs`). The fire re-reads `crewSeenAt`, and a
  refusal re-arms only when the crew moment has moved.
- `deck/test/idle-wake.test.mjs:60` asserts `idleNoted === START` (the crew moment). Spec 2 changes this to the nag time.
- `feat/stoppers-recount` `deck/stopper-kinds.mjs:51-65` (C3) reads `idleNoted` as epoch ms for its event time.
  Spec 2 keeps the type, so C3 needs no change and its minutes start at the nag. The two runs share no file.
- Recount (notes.md): since 2026-11-26 (the first `granted` row in `~/.claude/pilot/handoff-trace.jsonl`) there were 51 nags.
  31 came within 5 min of a grant (8 answered "Not idle", 23 other) and 20 came later (17 "Not idle": CI or integrate waits).

### Seams

| Seam | Interface | Folded | Category |
| --- | --- | --- | --- |
| crew-seen roster | `crewSeenAt(repo)`, `noteGrant(repo, now?)` (new), fed by `noteAgent` | nothing folded. The deletion test keeps it: the moment would reappear in lanes, server-wait and store-tickets | in-process |
| grant tool | `callTool('deck_ticket', { id, action: 'co-pilot' })` | nothing. The two grant paths share a one-line local after `setCoPilot` | in-process |
| idle note | `noteIdle(ticketId, crewSeenAt)`, `armIdle()`, the ticket's `idleNoted` | nothing. Episode check: `idleNoted >= crewSeenAt` in both | in-process (store write, timers) |

## 4. Ubiquitous language

- **grant**: `deck_ticket co-pilot` succeeding on an open yellow ticket. The moment is `Date.now()` at that call.
- **crew-seen moment**: `crewSeenAt(repo)`, the later of the last yellow-crew heartbeat and the last grant.
- **idle episode**: the time from one crew-seen moment until the crew is seen again. It gets at most one nag.
- **nag**: the deck's `Idle <id>: …` line on the ticket, written by `noteIdle`.

## 5. Locked decisions

- **L1** Grilling depth is forks (itm_1c2c40ed06ae). Only questions whose paths give materially different deliverables go to the deck.
- **L2** The spec in §2 is the user's (itm_d32015342797, Accept).
- **L3** The grant resets the in-memory crew-seen moment: `noteGrant(repo)` in `deck/agents.mjs`, called from
  `server-tools.mjs` after a successful `setCoPilot(id, true)`. Rationale: it is one rule input with no signature change, and a re-grant gets a new
  episode key for free. A restart already reads `startedAt`. Rejected: `max(crewSeenAt, coPilots[repo].at)` inside
  `idleYellowOf`. That is pure and persisted, but it changes three callers' signatures and buys nothing a restart does not already give.
  Also rejected: a reset inside `setCoPilot`, because it would make the store write reach into the roster.
- **L4** `idleNoted = Date.now()` at the nag, and an episode counts as noted while `idleNoted >= crewSeenAt`. Old stamps (the
  crew moment) satisfy this for their own episode, so no migration is needed. Rejected: an ISO string, which would change C3's type.
- **L5** The recount is a committed script under `docs/design/idle-nag-grant/`. It is not a `pilot stoppers` row, because stoppers-recount
  owns `deck/stopper-*.mjs`, and C3 cannot see grants.
- ADR 0259 amends ADR 0193 L7, the `idleNoted` stamp.

## 6. Assumed decisions

- **A1** *assumed*, posted itm_fbf3ecc92f87. The user answered "Out of this run: follow-on ticket", which is the default. The CI-wait cause (17 of 25 "Not idle": the pilot's own CI or integrate
  waits are not crew, ADR 0193 L5) is out of this run, as a follow-on ticket. Tradeoff: those wakes stay until then.
  Rejected: counting the pilot as crew in this run, which amends L5 and could hide a dead co-pilot while the pilot works other tickets.
  Verdict: stands — user pressed "Out of this run: follow-on ticket" on itm_fbf3ecc92f87
- **A2** *assumed*. QA environment: a scratch deck (`PILOT_DECK_DIR` temp dir, a free port) from a `qa/idle-nag-grant`
  worktree, as earlier runs used, plus the recount on read-only copies of the live store. Tradeoff: no live grant is watched.
  Rejected: the live deck, which would show real users' items to a test grant.
  Verdict: stands — scratch deck from a qa worktree, as earlier runs; recount on read-only copies

## 7. Out of scope

The CI-wait cause (A1), who counts as crew (ADR 0193 L5), the 20-min `CREW_IDLE_MS`, `pilot stoppers` C3, and blocking-bar's question timer.

## 8. Slices

Width 1; longest stem 1

| Slice | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- |
| S1 A grant starts the idle clock and the nag stamps its time | 1, 2, 3 | `deck/agents.mjs`, `deck/server-tools.mjs`, `deck/store-tickets.mjs`, `deck/server-wait.mjs`, `deck/test/idle-wake.test.mjs`, `deck/test/idle-grant.test.mjs` (new), `docs/design/idle-nag-grant/recount.mjs` (new), `docs/adr/0259-idle-nag-grant.md` (new) | – | `pilot:typescript-reviewer` | [S1](slices/S1.md) |

red team: I walked behaviour 1 against `server-tools.mjs:555-569` and `server-wait.mjs:368-402`. Arming runs on change
(`tellWaiters` → `armHandoffs` → `armIdle`). If it runs between `setCoPilot`'s write and `noteGrant`, it arms on the stale
moment with `at` already past. The fire then re-reads `crewSeenAt` (now the grant), `noteIdle` refuses as not due, and the
moved moment re-arms at T+20. So no nag, only one spurious timer, and the test drives `callTool` itself so that it sees both orders.
`noteGrant` placed before `setCoPilot` would reset the clock on a refused grant and mask a real idle on the current holder. S1 forbids that.
On the first-grant path, `noteGrant` must run inside the `.then` after `setCoPilot`, not before `planDrift`. Behaviour 1 covers it with a ticket that was never granted.
Old `idleNoted` values (crew moments) hold under `>=` for their episode, so no ticket re-nags at the deploy.

## 9. Acceptance evidence

1. A grant on a scratch deck whose crew was last seen hours ago gives no `Idle` line and no lane refusal before 20 min, and exactly one at 20 min.
2. The ticket's `idleNoted` equals the `Idle` line's `repliedAt`, and a quiet hour afterwards adds no second line.
3. The recount prints 31 of 51 near-grant nags on today's store. After the landing, the near-grant count over new nags is 0.

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 1, 2, 3 |
| idle-nag-grant | planned | feat/idle-nag-grant | – | – | S1 | 1-3 |
