# press-read-once: a press's refetches read the store once

## Overview

- **What changes**: When a press makes each open page and Rune view refetch, every page now reads the deck's store once and shares that read. Today each page re-reads and re-parses the whole store five or six times. Each change notice also records what sent it, and the deck's health answer lists, by source, how many notices came with no store write.
- **Why**: With 4 clients, one press caused about 12 whole-store parses on the daemon's main thread, at about 86 ms each. The press result showed late and `/api/health` stalled up to 1.5 s. 30 of 34 live notices carried no write, and nobody knows where they come from.
- **What you'll notice**: A press shows its result sooner on every open view, and the deck stalls less. `curl /api/health` shows a `notices` tally.
- **Can it be undone**: Two-way door. A revert restores the per-call reads. Nothing stored changes shape.

## 1. Problem

Every press on the deck makes each connected client refetch. Each refetch route (home page, thread page, `/api/view`'s thread clear, the change's own crew settle) parses the whole 7 MB store several times on the main thread. That is about 1590 ms of main-thread CPU per press with 4 clients (logbook, prof1). The problem analyst confirmed the cause by experiment: a stat-keyed read cut press-to-done and health max by 40 % or more, and reverting restored them (itm_555378e07468). Separately, most live change notices carry no store write, and their sources are unknown.

## 2. Spec

| # | Behaviour | Evidence | Bar |
| --- | --- | --- | --- |
| 1 | Each read a press triggers takes `deckSnapshot()` once and builds every list from it: GET `/`, `/items`, `/thread/<id>`, `/api/view`'s `seeThread`, `armHandoffs`' `settleCrew`. Writers keep a fresh `readDeck()`. | A test counts `deck.json` opens per request. A write followed by a GET shows the new state. | ≤ 1 per GET; 0 when nothing was written since the last snapshot |
| 1a | *(implied)* A thread page whose item carries a notice clears it with a write, then renders from one fresh snapshot. Today's `delete item.notice` would throw on the frozen deck. | A test: GET `/thread/<id>` on a notice item gives 200, and the notice is gone from the page and from the store. | ≤ 1 snapshot parse after the clear's write |
| 2 | One press with 4 clients costs at most two main-thread parses: the writer's read and one shared snapshot. *practitioner: a performance engineer counts parses per press across the daemon, not per route* | `bench-deck.mjs --press`, using the existing preload read counter, `BENCH_DECK_TRACE=1` for callers | ≤ 2 per press (before ~12) |
| 3 | A press with 4 clients shows its result sooner. *practitioner: the same engineer trusts only a same-sitting A/B* | `bench-deck.mjs --press`: 4 clients (Rune view thread, Rune view home, page `/`, page `/thread/<id>`), each refetching on `changed`; 10 presses 2.5 s apart; `/api/health` every 100 ms; `--root` base and fix interleaved twice in one sitting on one copy of the live store | Rune thread-view press-to-refreshed median ≤ 0.65 x base; health max ≤ 0.6 x base (before 689/622 ms and 380/354 ms) |
| 4 | No page throws or shows stale data on the shared read-only snapshot. | Tests render `/` (plus Everything), `/items` and `/thread/<id>` (plain, archived, with a notice), and run `seeThread` and `settleCrew`, all over a deep-frozen deck. QA opens each page after a press and after another process writes. | 0 throws over 7 paths; QA sees the write |
| 5 | Each live change notice names its source. `GET /api/health` returns `notices: { <source>: { sent, unwritten } }`, where `unwritten` counts notices sent while the store key was unchanged since the previous notice. | A test: no `announceChange`/`announce` call site omits a source, and a roster join counts as `unwritten`. The tally after a `--press` run, then after 30 min on the live deck (QA). | 0 untagged; the list of unwritten sources reported (before: 30 of 34 unwritten) |

## 3. Findings

- `deck/store-snapshot.mjs:40` `deckSnapshot()`: a deep-frozen parse keyed on the size, mtimeNs and inode of `deck.json` and `machine.json` (ADR 0236 L5). `snapshotParses()` counts its parses. The key is private (`statKey`, `:23`).
- `deck/view/reads.mjs:18` `readDeck()`: the Rune view's "Deck reads" seam. One snapshot gives `{ seq, items, runs (stored), numbers, agents, added, alerts, lanes, held }`. Only `view-worker.mjs:12` calls it. GET `/` needs exactly these fields.
- `deck/server-routes.mjs:125-161` GET `/`: `listItems`, `listStoredRuns`, `listDeckNumbers`, `listAdded` each call `readDeck()` (4 parses), and `deckLanes` reads the snapshot (1). `:163-170` `/items`: `listItems`, `listRuns` (2). `:206-235` `/thread/<id>`: `listItems`, `listRuns`, `listDeckNumbers`, `listAdded` (4). `:213-216` deletes `item.notice` in place.
- `deck/view/thread.mjs:80` `seeThread`: `listItems()` per Rune thread fetch. `deck/crew-settle.mjs:56` `settleCrew`: `listItems()` on every announce. `settledCrewHandoffsOf` and `armWaitRepaints` only read; `resolveItem` writes on its own fresh read.
- `deck/store-runs.mjs:280` `listRuns(deck)` and `:302` `listStoredRuns(deck)` already take a deck. `deck/store-core.mjs` exports `decksOf` and `addedOf` (used by `view/reads.mjs`).
- Renderers: every `.sort`/`.reverse` in `deck/ui/render-*.mjs` and `deck/view/*.mjs` runs on a filtered copy or on a local array (`render-pages.mjs:133`). The Rune views already render from the frozen snapshot in the worker.
- Line bar: `deck/test/facades.test.mjs:71` fails any deck file over 800 lines. `server-routes.mjs` and `server-wait.mjs` are at 799, `store-runs.mjs` at 795.
- Notice sites: `announceChange` (`server-wait.mjs:362`) emits to pages and waiters, then runs `armHandoffs`. 42 call sites: `server-routes.mjs` 21, `server-wait.mjs` 9, `agents.mjs` 4 (roster join and leave, wait hold and release: no store write), `server-tools.mjs` 3, `daemon.mjs` 2, `crew-settle.mjs` 2, `view/thread.mjs` 1, and `landing.mjs`'s injected `announce`.
- `GET /api/health` is `deck/health.mjs:23` `healthOf()`, an open route (loopback, no secret), pinged every 100 ms by benches and `pilot doctor`.
- `scripts/bench-deck.mjs` (275 lines) already starts a scratch daemon on a copied store with a preload that counts `deck.json` opens per thread and caller. It has no 4-client press mode. The analyst's `ab.sh` is not in the repo.
- deck-store-speed (itm_07f8cadfe11a) has not landed. `origin/feat/deck-store-speed` (4940d653) holds its plan only. This run builds on `hazzardrust-pilot` 80bddec5. Landing-order risk: both runs edit `server-routes.mjs` (its record route, our page routes) and `scripts/bench-deck.mjs` (its `--record`, our `--press`). The second to land merges hunks in different handlers.

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| `deck/store-snapshot.mjs` | `deckSnapshot()`, `snapshotParses()`, `storeKey()` (S2) | the one shared parse; S2 exposes the key it already computes | local-substitutable (temp store dir) |
| `deck/view/reads.mjs` | `readDeck({ agents, held }) -> Reads` | unchanged. GET `/` becomes its second caller, so home page and Rune home read alike | in-process |
| HTTP page routes in `deck/server-routes.mjs` | GET `/`, `/items`, `/thread/<id>` → HTML | each route's 2-5 store reads, now one deck | local-substitutable (test server on a temp dir) |
| `deck/notice-tally.mjs` (new, S2) | `noteNotice(source)`, `noticeTally()` | counting notices and comparing the store key | in-process |

Deletion test: `listItems`, `listDeckNumbers` and `listAdded` survive because writers and 50+ other callers use them, and they stay unchanged. `view/reads.mjs` earns its keep with two callers. A `page-routes.mjs` module would have been a fold whose only purpose was to free lines (L4), so it is not built. No fold slice.

## 4. Ubiquitous language

- **Snapshot**: `deckSnapshot()`'s deep-frozen parse, shared by readers until `deck.json` or `machine.json` changes.
- **Press path**: the reads one press sets off. These are the POST's write, the `changed` notice, `armHandoffs`, and each client's refetch.
- **Notice**: one `announceChange` call, the `changed` event that pages and waiters refetch on.
- **Source**: the short name an `announceChange` call gives itself, for example `reply`, `roster-join` or `handoff-timer`.
- **Unwritten notice**: a notice sent while the store key was the same as at the previous notice.

## 5. Locked decisions

- **L1** Readers on the press path share `deckSnapshot()`, and writers keep a fresh `readDeck()` (ADR 0236 L5, deck-store-speed L1). *Rejected:* a per-pass or stat-keyed cache inside `readDeck`. The analyst's stat probe shared the frozen deck with writers and returned "500 Cannot assign to read only property 'seq'" at `store-items.mjs:333`.
- **L2** Each page route takes one deck. GET `/` uses `view/reads.mjs`' `readDeck()`. `/items` and `/thread/<id>` take `deckSnapshot()` once and derive `listRuns(deck)`, `decksOf(deck)` and `addedOf(deck)`. *Rejected:* pointing `listItems()` at the snapshot, because 60 callers include writers that mutate.
- **L3** A thread page with a notice clears it with `clearNotice` (a write) and then takes one fresh snapshot to render. It never deletes from the snapshot. *Rejected:* rendering a notice-less copy of the item, which breaks the `items.includes(item)` identity that the nav and the archived flag use.
- **L4** `server-routes.mjs` and `server-wait.mjs` stay at or under 800 lines because each slice shortens the comments on the lines it rewrites. *Rejected:* moving the page routes to a new module. That would be a fold slice and a third slice, about 200 moved lines, for line count alone.
- **L5** The notice tally lives in daemon memory from start, keyed by source as `{ sent, unwritten }`. `unwritten` compares `storeKey()` with the key at the previous notice, so a write by another process counts as a write. *Rejected:* a persisted log, or a log line per notice (about 10 per press on the daemon's stderr).
- **L6** Build on `hazzardrust-pilot` 80bddec5, not on `feat/deck-store-speed`, which is plan only.
- **L7** Grilling depth: "No grilling" (the user's press; the pilot's pushback is itm_a50b25668c35). No design question is posted. Forks are assumed below and take the pilot's verdicts.
- This run's ADR is `docs/adr/NNNN-press-read-once.md`. It extends ADR 0236 L5 to the page routes.

## 6. Assumed decisions

- **A1** The notice tally is exposed on `GET /api/health`, an open loopback route. *Default:* health. *Trade:* any local process can read source counts. They hold no item text or ids, and the route already gives pid and root. *Rejected:* an authenticated `/api/notices`, because `server-routes.mjs` has no line room (L4).
  Verdict: stands — loopback, read-only, counts by source only, no item text or ids
- **A2** Every call site is tagged with its own source, all 42 (S2). *Default:* tag each. *Trade:* about 45 one-line edits across 9 files, and S2 runs after S1 on `server-routes.mjs`. *Rejected:* one `route` tag for every press route, which hides the sources line 5 exists to find.
  Verdict: stands — a single route tag would lose what the probe exists to show
- **A3** Two slices on the short path: S1 read-once plus the bench, S2 notice sources. *Default:* two. *Trade:* S1 carries the bench mode (about 90 lines). *Rejected:* a third slice for the bench, whose only evidence is S1's.
  Verdict: stands — two slices keep the short path; the bench is spec 3's evidence, so it belongs in S1
- **A4** QA environment: a scratch deck on this machine for the pages and the tally, and the bench on one copy of the live store taken at the start of the sitting. *Default:* as stated. *Trade:* the live 30-minute tally (spec 5) is read on the user's own deck after install, read-only. *Rejected:* measuring on the live daemon, which other sessions load.

red team: S1 as first drafted would have thrown on every thread page carrying a notice (`delete item.notice` on a frozen item), so L3 and spec 1a were added. It would also have failed the facades bar at 801 lines (`server-routes.mjs` +2 for the reads line and the import), so L4 was added. S2 as first drafted left `landing.mjs`'s injected `announce` and `agents.mjs`' `watchAgents` callback untagged, which would make "0 untagged" false; both are added to S2's files. Attacked and found sound: renderer sorts (all on copies), `settledCrewHandoffsOf` (read-only), and `listRuns`/`freshRuns` on frozen runs (already run in the worker).
  Verdict: stands — matches the analysis bench; No grilling skips the standing question

## 7. Out of scope

Suppressing, coalescing or debouncing notices, until spec 5's list is read (the ticket's next ranks). The Rune view build in the worker (~290 ms). Other read routes: `/api/items`, `/api/runs`, `/api/record` (deck-store-speed's S2). A delta view by sequence number. The archive window (deck-store-speed S1).

## 8. Slices

Width 1; longest stem 2

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | A press's page refetches read the store once (walking skeleton) | 1, 1a, 2, 3, 4 | `deck/server-routes.mjs`, `deck/view/thread.mjs`, `deck/crew-settle.mjs`, `deck/test/press-read-once.test.mjs` (new), `scripts/bench-deck.mjs`, `docs/adr/NNNN-press-read-once.md` (new) | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S1](slices/S1.md) |
| S2 | Each change notice names its source | 5 | `deck/notice-tally.mjs` (new), `deck/store-snapshot.mjs`, `deck/server-wait.mjs`, `deck/server-routes.mjs`, `deck/server-tools.mjs`, `deck/daemon.mjs`, `deck/agents.mjs`, `deck/crew-settle.mjs`, `deck/landing.mjs`, `deck/view/thread.mjs`, `deck/health.mjs`, `deck/test/notice-tally.test.mjs` (new) | S1 (`server-routes.mjs`, `crew-settle.mjs`, `view/thread.mjs`) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S2](slices/S2.md) |

## 9. Acceptance evidence

1. Open the home page, a thread page and the Rune deck on a scratch deck, press a reply, and each view shows it. Then write from another process (`deck_post`), and each view shows that too.
2. A thread with a notice opens, and its notice clears.
3. `bench-deck.mjs --press` prints ≤ 2 parses per press, and in an interleaved same-sitting A/B the Rune thread-view median is ≤ 0.65 x base and health max ≤ 0.6 x base.
4. `curl /api/health` shows `notices`, and the sources with `unwritten > 0` are listed in the QA report.

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | | | | – | 1, 1a, 2, 3, 4 |
| S2 | planned | | | | S1 | 5 |
| press-read-once | planned | feat/press-read-once | | | S1, S2 | 1-5 |
