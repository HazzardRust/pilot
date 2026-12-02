---
status: proposed
date: 2026-11-30
tags: [deck, rune, keyboard, speed, store]
supersedes: []
superseded_by: []
paths: [deck/store-snapshot.mjs, deck/view/reads.mjs, deck/store-runs.mjs, scripts/bench-deck.mjs, deck/rune/src/app.rs, docs/design/deck-ui-keyboard-speed/architecture.md]
---
# Enter presses, rings draw whole, long lines end in "…", and the view and the waits read one parsed store

We decided that Enter presses the control Tab focused through Rune's `web_focus`, that the body is inset by the focus ring's extent, that long text is cut by rune's own `.truncate()`, that the view and every parked wait read one stat-keyed, deep-frozen store snapshot, and that the Rune deck echoes a sent reply at once.

## Context

Enter did nothing on a focused Reply, Done or tab: Rune presses a focused button on Space, and sends Return to a window's default button unless `cx.web_focus()` is on. Reply's focus ring lost its left edge to the centre body's clip. Tab labels and status lines overran their space. And the deck answered slowly on the real store (1392 items, 6.25 MB): one view parsed `deck.json` six times, about 43 ms each, and every parked wait parsed it again on each change, so a press with five waits took 2.8 s to come back as a refetched view.

## Decision

- **L2** Enter is Rune's `cx.web_focus()`, set on every run of the view, as its docs require. Text fields keep deciding Return themselves.
- **L3** The ring is kept whole by insetting the body's content by the ring's extent (3 px, inside the existing `space::s2`).
- **L4** Truncation is rune's `.truncate()` in a bounded width, the pattern ten sites already use. No helper of our own.
- **L5** The store snapshot lives in a new module, `deck/store-snapshot.mjs`, since `store-core.mjs` is near its 800-line bar. Writers keep a fresh `readDeck()`, because they mutate what they read.
- **L6** Spec 4's numbers come from one bench, `scripts/bench-deck.mjs`, run on a copy of the store. It counts the store reads the view and the waits make per change, as well as timing them.
- **A3** `deckSnapshot()` returns the store as `readDeck()` does, deep-frozen, parsed again only when the stat of `deck.json` or of the `machine.json` beside it changes: path, size, mtime in nanoseconds and inode. Every write, from any process, replaces the file by rename, so the key changes with no in-process hint and no expiry by time. The view's reads, `repliesSince` and `deckLanes` read it. A reader that tries to change it throws a `TypeError`.
- **A4** The Rune deck shows a sent reply at once as a local echo, marked as sending, until the deck's copy replaces it. A refused send withdraws it and keeps the text in the box.

## Rejected

- An `on_key` per control (54 press sites) and `default_button` (one per window), for Enter.
- An inset ring (a negative offset), which changes the look of every control.
- A clone per read: a clone of the deck is 24 ms against a 53 ms read, so it saves under half.
- Screen-scoped view regions: the view's build is only 33 ms of the 356.
- A store snapshot keyed on time, or on an in-process "written" flag: CLI processes write the store too.
- An HTTP or browser cache: the view is 13 KB, and the time went to parsing on the server.
- Server speed alone for the reply: it still leaves about 300 ms between the press and the text.

## Consequences

- One parse per change serves one view and every parked wait (measured 11 before, 1 after), and a view on the real-size store answers in about a fifth of the time (262 ms before, 48 ms after on the bench).
- A reader of the store snapshot must stay pure: a region or a wait that sorts or edits what it is handed throws instead of corrupting the next reader's view. The suite runs every region.
- The writers' path is untouched here: a reply's write still takes about 1.4 s on the real store, so press-to-refetch is a later slice's bar.
- The store snapshot holds one parsed deck in the daemon's memory for its life.
