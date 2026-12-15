# archive-speed: the archive opens fast, stays fast, and never shows another screen's thread

Ticket `itm_6f474cbd3bed`. Base `hazzardrust-pilot` (db4ac414) on `origin`; PR target `hazzardrust-pilot`.

## Overview

- **What changes**: The window app's archive loads one section at a time instead of every record at once, searches and sorts on the deck, and keeps its records in memory between opens. A burst of changes causes one refresh, not one per change. Pressing Archive inside a thread no longer shows that thread's header. Ages read "4m", not "T+4m".
- **Why**: The archive took 4 to 7 seconds to open and lagged on every change while open, and the archive screen showed the old thread's header.
- **What you'll notice**: The archive opens in under a second, then in under a third of one. Older days show their counts and load when you open them. Search still finds every record.
- **Can it be undone**: Two-way door: a revert restores the old archive. Nothing stored changes; the speed log gains rows of one new kind.

## 1. Problem

In Rune, opening the archive takes several seconds and it lags on every store change while open. Pressing Archive from inside a thread shows the old thread's head on the archive screen. The user: "it bugs out", "the archive lags". Ages print as "T+4m"; the user wants "the actual values".

## 2. Spec

`*a*` marks a bar resting on an assumed decision in §6. Measured befores are the ticket's (itm_6f474cbd3bed), not re-measured.

| # | Behaviour | Evidence | Bar |
| --- | --- | --- | --- |
| 1 | Opening the archive serves every section heading (day or month) with its row count, and rows only for the sections the window has open, at most 100 each with "Show more" adding 100. The credential scan runs on served rows only, through a memo by string value held in the view worker. *practitioner: data-grid engineer: page the rows, never the headings* | `archivePage` tests on a 34k-row fixture; live on a store copy | open <1 s and <1 MB (before 5.7-6.6 s, 16.6-17.2 MB); a seeded credential row shows withheld; 100 rows per open section *a* (A1) |
| 2 | Search, the kind filter and sort run on the deck over every row, matching the withheld text, never the raw. | `archivePage` test: a match in a closed older section is counted and served when opened; a credential's prefix finds nothing | 34k fixture: match found; warm search <0.5 s; 0 rows found by a credential prefix *a* (A3) |
| 3 | A burst of store changes costs each client one fetch in flight and at most one queued, never one per change, with no added delay for a lone change. *practitioner: client engineer: single-flight, latest wins* | Rune `Dirty` test and web `singleFlight` test; replay of the case's 16 events over 90 s | fetches ≤ 2 × bursts, and never more than one per change (before 16 serial, max lag 7.8 s); lone change fetched at once *a* (A2, A7) |
| 4 | Rune draws centre regions only from a view built for the screen on show, so no screen shows another's regions while its own view is on the way. | `centre_region` test; probe from-thread | from-thread draws [] (before ["kind","thread-back","thread-head"]); thread to home: 0 old head or body; thread to thread unchanged |
| 5 | Opening an archive row reads that one row from the worker's index, not every row. | `archiveDetail` test; live on the store copy | warm <0.3 s (before 5.9-6.1 s for 794 bytes) |
| 6 | The view worker keeps archive rows in memory between builds: JSON-lines files read on from their last byte offset, month files held until their size or mtime moves, live-store kinds rebuilt per change. | `archiveSource` tests; live warm open on the store copy | warm open <0.3 s (spec 1 alone about 0.9 s) |
| 7 | Each archive view carries its build time, and Rune writes it to its speed log, so growth shows before the worker's 10 s timeout. *practitioner: SRE: time the thing that can hit the cliff* | `pilot speed` on a log with archive rows | `pilot speed` prints archive build p50 and p95 (before: no row, case logbook:15) |
| 8 | Rune shows an age as its value alone ("4m", "2h5m", "3d4h"), on cards and the "Seen by" receipt. | `since` test red then green; grep | grep for "T+" over deck sources outside tests: 0 lines; a card and a receipt looked at |

*Cannot mean here*: the web deck has no "T+" (`deck/ui/js/time.mjs:53` prints "6 mins ago") and no archive list, so spec 2, 4 and 8 are Rune's. Spec 3 covers both clients.

## 3. Findings

- `deck/archive.mjs:57` `withheld` runs `findCredential` (`deck/credential.mjs:129`, ~40 regexes) on every string; `:94-103` `archiveRows` builds every kind on every call, no cache. Fourteen kind modules (`deck/archive-kinds/*.mjs`) each `rowsOf(source)` over the whole file; `memory`, `usage`, `trace` read through `json-lines.mjs`, which re-reads the file whole.
- `deck/view/archive.mjs:13-22` builds every row into `daySections` (`deck/ui/render-pages.mjs`): a day per recent date, a month per older one, only today's `open`. Live store: `memory.jsonl` 2.1 MB, `deck.json` 5.8 MB, month files 3.2 and 4.5 MB (`ls -la ~/.claude/pilot`).
- `deck/archive-detail.mjs:37` builds every row to find one, then `:39` reads every item again.
- `deck/view-worker.mjs`: one persistent worker (`deck/view-pool.mjs:35`, 10 s timeout); module state in it survives between jobs, which is where the cache lives.
- Rune: `regions/archive.rs:306-321` `filter_rows` and `:280-301` `sort_rows` run client-side over every row (ADR 0220 L6); `Local.folded`, `search`, `kind` are window state; `client.rs:58-64` `Query` has screen, run, all, ticket, id; `app.rs:55-63` `go` pushes history, `:93` `visit` asks live; `app.rs:139` `centre_key` uses screen and id only, so archive params keep the scroll.
- B1: `app.rs:451` `region` closure has no screen check, and `:503` reads `s.view.regions.get("thread")` past it; `:530-534` and `:546` gate on `s.query.screen` only.
- A2: `live.rs:202-211` refetches per buffered `changed` line, serially; `live.rs:82-91` `ask` spawns a fetch per ask; web `deck/ui/js/live.mjs:362` refreshes per event. Emitter `deck/server-wait.mjs:633`, file at 799/800 lines.
- `/api/view` surface: route `deck/server-routes.mjs:189-195` (795/800); callers Rune `client.rs:148`, `scripts/archive-timing.mjs`, `scripts/bench-deck.mjs`. New params ride the existing query; `view/index.mjs:32` documents `query`.
- Speed log: Rune `speed.rs` `Row` per press; `deck/speed-summary.mjs` reads `rune-speed*.jsonl`. `NEVER_SHOWN` excludes it from the archive.
- Ages: `regions/queue.rs:156-169` `since`; `regions/thread.rs:65` uses it; tests `tests/deck/centre.rs:240`, `chat.rs:441-444` pin "T+".
- S3, measured on a store copy (2026-12-16, 35,620 rows): `deck.json` parse 285 ms, month files 198 ms (2,806 items); per-kind `rowsOf` ms without scan: audit-file 55, backup 174, classifier 26, friction 17, handoff 3, memory 96, report 36, run 15, switch 7, log 73, thread 26, tickets 3, trace 21, usage 74. `archiveSource` cold 823 ms, warm 3-5 ms; `archivePage` over the warm rows 228-262 ms, which is what remains of a warm open.
- **unconfirmed**: memo cold pass 2.8 s holding on the 34k fixture (S2); web `live.mjs` refresh order under single-flight (S5).

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Archive page | `archivePage(ask, rows, now)` in `deck/archive-page.mjs` | sectioning (from `view/archive.mjs`), filter and sort (from Rune `archive.rs`), per-section window, withholding of served rows | in-process |
| Shown text | `withheld(value)`, `shownRow(row)`, `warmWithheld(rows)` in `deck/archive-withheld.mjs` | the string memo and its bound | in-process |
| Archive source | `archiveSource(dir)` in `deck/archive-cache.mjs` → `{ rows, byId, items }` | per-file signatures, JSON-lines offsets, month-file hold | local-substitutable (temp store dir) |
| Archive detail | `archiveDetail(id, dir)` | the join, now over `archiveSource` | local-substitutable |
| Rune fetch | `Dirty::mark`, `Dirty::take` in `live.rs`; `Inbox::ask` | per-line refetch and per-ask threads | in-process |
| Web fetch | `singleFlight(fetch)` in `deck/ui/js/live.mjs` | per-event refresh | in-process |
| Centre region | `centre_region(s, name)` in `app.rs` | the `region` closure and the direct `get("thread")` | in-process |

Deletion test: `view/archive.mjs` and `view/archive-detail.mjs` stay thin, as every region in `REGIONS` is (the codebase's pattern); `archiveRows` stays for the coverage tests.

## 4. Ubiquitous language

- **Section**: one day or month heading of the archive and its rows, keyed `2026-12-15` or `2026-10`.
- **Window**: how many of an open section's rows are served (100, then +100 per Show more).
- **Shown text**: a row's strings after `withheld`; what search matches and what leaves the worker.
- **Archive source**: the worker's resident rows, index by id and parsed items.
- **Single-flight**: one fetch in flight per client, at most one queued, the latest query wins.

## 5. Locked decisions

- **L1** No credential reaches the view (archive-page L5): only shown text leaves the worker; search matches shown text. Rejected: raw search, an oracle on a credential's prefix.
- **L2** The view writes nothing to the store (ADR 0238 L6): the archive's build time rides in the view and Rune writes the speed row. Rejected: the worker appending to a log.
- **L3** ADR 0220 L6 is amended: the deck pages, filters, sorts and searches the archive; Rune draws what it is sent. Rejected: keeping every row in the window (17 MB, growing ~1000 rows a day). The run's ADR is ADR NNNN `docs/adr/NNNN-archive-speed.md`.
- **L4** Spec 8 is Rune-only; the web deck's "N ago" stays.
- **L5** The route change is line-neutral: `archive: Object.fromEntries(query)` on the `asked` line, validated in `view/archive.mjs`.
- **L6** The cache lives in the one view worker and dies with it; a fresh worker's first open costs about spec 1's 0.9 s.
- **L7** Rune's archive asks (folds, Show more, search, kind, sort) replace the query without a history entry and go through single-flight `ask`; no debounce timer.

## 6. Assumed decisions

- **A1** `Level: functionality` A page is a section window: every heading with its count, 100 rows per open section, +100 per Show more. Trades: a fold press is a fetch (~0.3 s warm). Rejected: a flat first-N page (memory alone is ~1000 rows a day, so older days need many presses); a scroll window (folds break offsets). Asked on itm_a406816e7809.
  Verdict: stands — default taken unanswered on itm_a406816e7809
- **A2** `Level: functionality` Coalescing is client single-flight in Rune and the web deck. Trades: up to two fetches per burst instead of one. Rejected: a 100-250 ms emitter debounce (adds delay to every change, still queues when changes come slower than a fetch, and `server-wait.mjs` is 799/800). Asked on itm_a3edcf05f74c.
  Verdict: stands — default taken unanswered on itm_a3edcf05f74c
- **A3** `Level: functionality` Search matches shown text. Trades: a cold first search scans every string once (~2.8 s measured). Rejected: raw text. Asked on itm_4141d77211d5.
  Verdict: stands — default taken unanswered on itm_4141d77211d5
- **A4** `Level: technical` The memo warms in the worker's idle time in ≤20 ms chunks after a page is served, and is cleared past 500k entries. Rejected: no warming (first search ~3 s).
  Verdict: stands — default taken unanswered on itm_0bf4a1fabd02
- **A5** `Level: technical` Build time travels as `buildMs` on the archive region. Rejected: Rune's round-trip time alone, which hides where time goes.
  Verdict: stands — default taken unanswered on itm_3a8358e2da8c
- **A6** `Level: technical` Detail finds a row by id alone through `byId`. Rejected: kind and id in the URL (changes a press's query).
- **A7** `Level: functionality` Spec 3's bar reads "fetches ≤ 2 × bursts, and never more than one per change", A2's own trade; "bursts + 1" needs the debounce A2 rejected (S5's replay: 2 per burst). Asked on itm_a2db289574c1, closed on this default.
- **A8** `Level: technical` S1 (646 changed lines) and S2 (759) each stay one slice past the 400-line limit: code about 320 and 190 lines, the rest tests, the ADR and S2's deletion of Rune's own filter and sort. Decided by `main`; listed at Gate 2.
  Verdict: stands — default taken unanswered on itm_b9d4d7505420
- red team: S1 and S2 both write `withheld`'s module and `archive.mjs`. Moved the memo into `deck/archive-withheld.mjs` (S1 creates, S2 owns warming) so S3 alone owns `archive.mjs` after S1.
- red team: S8 writes its row where the view lands in `live.rs`, which S5 rewrites; S8 comes after S5.
- red team: S2's per-keystroke ask through `go` would push history per key; L7 and S1's `requery` replace it.
- red team: `centre_key` attacked for scroll resets on archive params: it keys screen and id only, none found.

## 7. Out of scope

A memory-sample roll-up (R2 LATER), delta push (R3 NEVER), an archive in the web deck, a faster `findCredential`, other screens' view build times.

## 8. Slices

Width 4; longest stem 3

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | The archive opens with every heading and only open sections' rows | 1 | `deck/archive-page.mjs` (new), `deck/archive-withheld.mjs` (new), `deck/archive.mjs`, `deck/view/archive.mjs`, `deck/server-routes.mjs` (line 191 in place), `deck/rune/src/client.rs`, `deck/rune/src/regions/archive.rs`, `deck/test/archive-sections.test.mjs` (new), `deck/rune/tests/deck/archive.rs`, `docs/adr/NNNN-archive-speed.md` (new) | – | `pilot:typescript-reviewer`, `pilot:rust-reviewer` | [S1](slices/S1.md) |
| S2 | Search, kind and sort find every row | 2 | `deck/archive-page.mjs`, `deck/archive-withheld.mjs`, `deck/rune/src/regions/archive.rs`, `deck/rune/src/client.rs` (fields), `deck/test/archive-search.test.mjs` (new), `deck/rune/tests/deck/archive_filter.rs`, `deck/rune/tests/deck/archive_lag.rs` | S1 (`archivePage`, `archive.rs`), S5 (single-flight `ask`) | `pilot:typescript-reviewer`, `pilot:rust-reviewer` | [S2](slices/S2.md) |
| S3 | The worker keeps archive rows between opens | 6 | `deck/archive-cache.mjs` (new), `deck/archive.mjs`, `deck/archive-kinds/json-lines.mjs`, `deck/test/archive-cache.test.mjs` (new) | S1 (`archive.mjs`) | `pilot:typescript-reviewer` | [S3](slices/S3.md) |
| S4 | A row's detail reads one row | 5 | `deck/archive-detail.mjs`, `deck/test/archive-detail.test.mjs` | S3 (`archiveSource`) | `pilot:typescript-reviewer` | [S4](slices/S4.md) |
| S5 | A burst of changes is one fetch | 3 | `deck/rune/src/live.rs`, `deck/ui/js/live.mjs`, `deck/rune/tests/deck/live.rs`, `deck/test/live.test.mjs` | – | `pilot:rust-reviewer`, `pilot:typescript-reviewer` | [S5](slices/S5.md) |
| S6 | No screen draws another screen's regions | 4 | `deck/rune/src/app.rs`, `deck/rune/tests/deck/nav.rs` | – | `pilot:rust-reviewer` | [S6](slices/S6.md) |
| S7 | Ages without "T+" | 8 | `deck/rune/src/regions/queue.rs` (`since`), `deck/rune/src/regions/thread.rs` (doc line), `deck/rune/tests/deck/centre.rs`, `deck/rune/tests/deck/chat.rs` | – | `pilot:rust-reviewer` | [S7](slices/S7.md) |
| S9 | A warm archive open pages under 0.3 s (added) | 1, 6 | `deck/archive-page.mjs`, `deck/test/archive-page-warm.test.mjs` (new) | S2 (`archive-page.mjs`), S3 (`archiveSource`) | `pilot:typescript-reviewer` | [S9](slices/S9.md) |
| S8 | Archive build times in `pilot speed` | 7 | `deck/view/archive.mjs` (`buildMs`), `deck/rune/src/speed.rs`, `deck/rune/src/live.rs` (one call), `deck/speed-summary.mjs`, `deck/test/speed-summary.test.mjs` | S1 (`view/archive.mjs`), S5 (`live.rs`) | `pilot:rust-reviewer`, `pilot:typescript-reviewer` | [S8](slices/S8.md) |

Walking skeleton: S1, the deck's paged archive drawn by Rune end to end. Ready at start: S1, S5, S6, S7. Security is reviewed once on the feature's diff (credential handling, the route's query).

Neighbour deck-media (`feat/deck-media`, lands first) owns `deck/ui/js/live.mjs` (its S5), `regions/queue.rs` (S11), `regions/thread.rs` and `client.rs` (S6), and adds 2 lines to `server-routes.mjs` (797 after). Overlap is rebase conflicts in S1, S5, S7; this run merges its base before each slice. The stale worktree `pilot-slice-archive-page-s1` (merged branch) holds an uncommitted edit to `deck/rune/tests/deck/live.rs`, S5's file; untouched.

## 9. Acceptance evidence

On a copy of the live store with Rune: (1) open the archive from home: headings with counts, today's rows, under 1 s, then under 0.3 s on the second open; (2) open an older day: its first 100 rows, Show more adds 100; (3) search a word from a month-old record: it is found; a seeded credential row shows withheld and its prefix finds nothing; (4) open a row: detail under 0.3 s; (5) press Archive inside a thread: no thread head at any frame; (6) post 16 replies in a burst: Rune and the web deck refresh at most twice per burst, never more than once per change; (7) a card reads "4m", a receipt "Seen by pilot · 4m"; (8) `pilot speed` prints archive build p50 and p95.

## 10. Status table

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 1 |
| S2 | planned | – | – | – | S1, S5 | 2 |
| S3 | planned | – | – | – | S1 | 6 |
| S4 | planned | – | – | – | S3 | 5 |
| S5 | planned | – | – | – | – | 3 |
| S6 | planned | – | – | – | – | 4 |
| S7 | planned | – | – | – | – | 8 |
| S8 | planned | – | – | – | S1, S5 | 7 |
| S9 | planned (added) | – | – | – | S2, S3 | 1, 6 |
| archive-speed | planned | feat/archive-speed | – | – | S1-S9 | 1-8 |
