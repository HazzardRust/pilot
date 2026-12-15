---
status: proposed
date: 2026-12-15
tags: [deck, rune, archive, performance]
supersedes: []
superseded_by: []
paths: [deck/archive-page.mjs, deck/archive-withheld.mjs, deck/archive.mjs, deck/view/archive.mjs, deck/server-routes.mjs, deck/rune/src/client.rs, deck/rune/src/regions/archive.rs, docs/design/archive-speed/architecture.md]
---
# The deck pages the archive; Rune draws what it is sent

We decided that the deck serves the archive a page at a time: every section's heading and row count, and rows only
for the sections the window has open, 100 each with Show more adding 100. The deck also takes over search, the kind
filter and sort, so Rune draws what it is sent. This amends ADR 0220 L6, where the server sent every row and Rune
sorted, filtered and searched the rows it held.

## Context

ADR 0220 L6 sent every archive row in one view so a keystroke asked the deck nothing. The store grew to about 34,000
rows (~1,000 a day): the view reached 16.6-17.2 MB and took 5.7-6.6 s to open, every string of every row going
through the credential scan on each build (ticket itm_6f474cbd3bed).

## Decision

- **L1**: only shown text leaves the view worker. The credential scan runs on the rows a page serves, through a memo
  by string value that lives as long as the worker; search matches shown text, never raw. Rejected: raw search, an
  oracle on a credential's prefix.
- **L2** (amends ADR 0220 L6): the page is a section window (`archivePage` in `deck/archive-page.mjs`): every heading
  with its count, 100 rows per open section, +100 per Show more. A fold press or Show more is a fetch. Rejected: every
  row in the window (17 MB, growing); a flat first-N page, where older days need many presses; a scroll window, whose
  offsets folds break.
- **L3**: the window's ask rides the existing `/api/view` query (`open=k1,k2`, `more=k:n`), passed whole as
  `archive: Object.fromEntries(query)` on the route's one `asked` line and validated in `deck/view/archive.mjs`; a
  value that cannot be read falls back to its default.
- **L4**: Rune's archive asks replace the query without a history entry (`requery`), so Back leaves the archive
  rather than walking its folds.

## Consequences

- The archive opens with today's rows and every older section's count; opening an older section costs a fetch.
- Until search, kind and sort move to the deck (archive-speed S2), Rune's filter acts on the rows it was served.
