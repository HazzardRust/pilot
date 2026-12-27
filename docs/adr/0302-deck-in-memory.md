---
status: proposed
date: 2026-12-24
tags: [deck, store, speed, durability]
supersedes: []
superseded_by: []
paths: [deck/deck-draft.mjs, deck/store-rows.mjs, deck/store-takeover.mjs, deck/store-back.mjs, deck/store-core.mjs, docs/design/deck-in-memory/architecture.md]
---
# The deck is one frozen copy in memory over SQLite rows, and a save writes only what changed

We decided that the daemon holds the store as one frozen tree, that `readDeck()` gives writers a copy-on-write draft over it, and that `writeDeck()` saves only the changed threads and records as rows of `deck.db` in one transaction. This amends ADR 0157 (a backup per write), ADR 0230 (`machine.json` holds the machine state), and ADR 0236 L5 and ADR 0243 (writers read the file afresh).

## Context

Most reads parsed the whole store again, 111 ms for 7 MB, and each change reread and rewrote it: a press saved in 248 ms, and the deck stood frozen 18-23 s of every 100. A prototype of this design saved in 14-23 ms.

## Decision

- **L1** A tree in memory over SQLite rows, one per thread, record and other top-level field.
- **L2** WAL with `synchronous=FULL`: 4.4 ms a save against 4.1 for NORMAL.
- **L3** `readDeck()` and `writeDeck()` keep their names, so about 60 write sites stay as they are.
- **L4** A row holds its portable form and its machine-bound part apart, so one transaction covers both and an export leaves the second out.
- **L5, L6** A `deck.json` that holds a real deck always wins and is taken over at the daemon's start or the first save, never on a read; after it, `deck.json` is a version 5 marker the previous version refuses.
- **L7** The marker carries the deck numbers, so the status line opens no database.
- **L8** The view worker reads the rows itself, over its own read-only connection.
- **L9** A save from an older copy is refused with 409 and changes nothing.

## Rejected

- An appended log: its own compaction and torn-line repair.
- Rows with no tree: 164 whole-deck reads would each need rewriting before it gained anything.
- Sharing the parse alone: the whole file is still rewritten on each press.
- A clone per write: 7 MB each.

## Consequences

Node 22.13 is the floor. Going back to an older version takes `pilot store write-back`. The backup is written on a timer, not per save, so a damaged database can lose the changes since the last one. A power cut is not tested. The store directory cannot be removed on Windows while a process has the database open.
