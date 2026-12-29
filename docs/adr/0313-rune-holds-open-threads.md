---
status: proposed
date: 2026-12-27
tags: [deck, rune, view, worker, speed, adr]
supersedes: []
superseded_by: []
paths: [deck/view/derived.mjs, deck/view/threads.mjs, deck/view/index.mjs, deck/rune/src/held.rs, deck/rune/src/live.rs, deck/rune/src/client.rs, deck/rune/src/layout.rs]
---
# Rune holds every open thread and keeps the panes that did not change

We decided that the Rune window holds every open thread in memory before the user presses one, draws a held thread on the
press, and replaces it with the daemon's fresh answer. Before this, Rune kept no view, so each switch waited for a whole
view to be built. A held thread may be a few seconds old, and we accept that because the fresh answer always follows and
the daemon still refuses a press on something out of date. We rejected keeping only the screens already visited, where a
first press still waits. Closed threads are not held.

The threads come through the existing view read as `screen=threads`, built on the one view worker (ADR 0238). They come in
parts of about 50 ms, and a view the user waits for goes between two parts. We rejected one job for all threads, which puts
over a second in front of a press, and a second worker, which costs about 85 MB. The worker remembers a hash of each
thread it sent and its own count, the mark, and sends only the threads that differ. When only a
thread's arrows moved, its `nav` goes alone, in `navs`, since one open or close moves many. The mark is not the store's `seq`,
because names and lanes change what a thread shows with no store write. A load writes nothing, so it never marks a thread
read. An older daemon answers 404 to the unknown screen, and the window then asks per press as before.

A side pane is kept, not built again, until something it reads changes. Its key is a stamp per region, raised only when
the region's data differs, with the theme and the minute; the pane's own state is `Tracked`. We rejected hashing what the
pane shows, which spends part of the gain on every frame. Rune's debug check builds each kept pane again and compares what
is drawn, but not its handlers, so a handler in a kept pane holds an id and looks its item up when pressed.

**Consequences**: a change on the deck makes the worker check every open thread again, at most once every 2 seconds. A new
value read by a side pane must be a stamp or `Tracked`, or the pane goes stale.
