---
status: proposed
date: 2026-12-03
tags: [deck, store, archive, speed]
supersedes: []
superseded_by: []
paths: [deck/store-archive.mjs, deck/daemon.mjs, deck/record-answer.mjs, deck/store-snapshot.mjs, scripts/bench-deck.mjs, docs/design/deck-store-speed/architecture.md]
---
# A closed item leaves the live store after a day, and a record ask reads the store once

We decided that the daemon's archive pass moves a closed item out of `deck.json` once it is a day old instead of thirty, keeping every item whose ticket is still open, and that `GET /api/record` reads one shared snapshot of the store instead of eight fresh parses. This amends ADR 0157 A1 (30 days) and keeps ADR 0236 L5 (writers keep a fresh `readDeck()`).

## Context

Every press reads and writes the whole live store. On 2026-12-02 it held 1633 items, 212 of them open; at the 30-day window the pass kept all 1633. Press-to-refetch took 1157-1181 ms loaded, and a record ask parsed `deck.json` eight times, stalling the daemon's other requests. Several readers need a closed item while its run is still going: landing reads the gate1's `resolvedAt`, the closing report and `isReportOwed` read the run's closed threads.

## Decision

- **L1** Readers of the record route share `deckSnapshot()`; writers keep a fresh `readDeck()` (ADR 0236 L5).
- **L2** The record route calls `recordAnswer(query)`, which takes the snapshot once and passes it to every helper as an optional last argument.
- **L3** The record handler moves to `deck/record-answer.mjs`, since `server-routes.mjs` is at its 800-line bar.
- **L4** `ARCHIVE_DAYS` is 1, with the pass cadence unchanged (at start, then every 24 h), so a closed item stays live one to two days. Amends ADR 0157 A1.
- **L5** The open-ticket rule joins `keptIds`: an item whose `ticket` names an open item stays live, however long ago it closed.
- **L6** `deck_read {id}` returns an archived item when the live store lacks the id. It already did, through `selectItems` in `deck/read.mjs`, so no code changed for it.
- **L7** The record bar is read on the integrated tip; if `idleRecordOf` still costs over 100 ms on an archived store, an id map in `ownerFilter` and `parkedTicketOf`, and no more.

Home's settled history shows only what is still live; older items are on the Archive page.

## Rejected

- An hourly archive pass: more full-store rewrites for a smaller gain.
- Teaching each closed-item reader `archivedItem` instead of the open-ticket rule: four readers, each a month-file read on a hot path.
- A per-pass cache inside `readDeck`: writers mutate what they read, so a writer that mutates then throws leaves the mutation for the rest of the pass.
- Changing `listItems()` to the snapshot: 60 callers, any of which may sort or mutate.
- Home's history reading month files: a disk read on every home render.

## Consequences

The live store keeps open work and the last day or two of closed items, about a third of it on the 2026-12-02 store. A three-day-old item is one page further, on the Archive page or by id. No item is lost: the archive is written before the live store, as ADR 0157 has it.
