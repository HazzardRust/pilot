# deck-store-speed: a smaller live store and one parse per record ask

## Overview

- **What changes**: Finished items leave the live store for the monthly archive after one day instead of thirty. The record that every session's stop check and every wait asks for reads the store once, not eight times.
- **Why**: Every press reads and rewrites a 7 MB store that is mostly old finished items. Each record ask held the deck busy for about a second and a half, so waits said "not answering".
- **What you'll notice**: Presses show their result sooner. Waits and stop checks stop timing out. Finished items older than a day are on the Archive page.
- **Can it be undone**: Two-way door; a revert restores the thirty-day window, and archived items stay readable by id. Affects every session on this machine's deck.

## 1. Problem

The deck feels slow and its daemon stalls. Two causes were confirmed by experiment on a copy of the 2026-12-02 store (7.1 MB, 1612 items):

- Every press reads, parses, rewrites the whole store. 1404 of 1612 items were closed and kept 30 days. A copy without old closed items cut press-to-refetch by 36-41 %; restoring it brought the time back.
- Every `GET /api/record` parsed the whole store 8 times on the daemon's main thread, about 1.5 s per call. Stop hooks, `pilot wait` and `feature-pr.mjs` call it. One read-only client every 2 s reproduced the live 1.4-3.75 s health stalls. A stat-keyed read cache cut record median to 0.30-0.70 x; removing it restored the stall.

## 2. Spec

| # | Behaviour | Evidence | Bar |
| --- | --- | --- | --- |
| 1 | At the daemon's archive pass (start, then every 24 h), a closed item closed over 1 day ago leaves the live store for `deck.archive-YYYY-MM.json`. Stays: open items, notice-carrying ones, **any item whose `ticket` names an open ticket** *(implied: a run's gate1 and questions are read until it lands)*, and tickets a staying item names. | `store-archive.test.mjs` with the 1-day window and the open-ticket rule; `keptIds` on the 2026-12-02 store copy. *practitioner: a storage engineer sizing the hot set: counts kept items on the real store, not a fixture* | live items ≤ 0.40 x before (probe today: 561 of 1633) |
| 2 | No item is lost: every id of the store before the pass is in exactly one of the live store or a month file; an archived item opens on its thread page and comes back from `deck_read` by `id` *(implied: deck_read today reads the live store only)*. Atomic write and `.bak` unchanged. | A test: ids before = live ∪ archived, no duplicate; `deck_read {id}` of an archived item returns it. | 0 lost of 1633 on the copy |
| 3 | No open view and no landing changes after the pass: each live-store reader of a closed item (§3 table) still finds what it found. Home's settled history shows only what is still live; older items are on the Archive page (*assumed*, A1). | §3's reader table, each row a test or a keep rule; QA after an archive pass opens home, a landed gate2's thread, the Archive page, a closing report. | 0 views differ but A1's |
| 4 | Press-to-refetch is faster on the real store. | `node scripts/bench-deck.mjs --store <copy> --waits 5 --runs 10 --root <base>` then `--root <fix>`, twice interleaved, one sitting, 2026-12-02 copy. *practitioner: a performance engineer trusts only same-sitting A/B (timings swing 2-4 x under other sessions)* | median ≤ 0.70 x base (before 1157/1181 ms loaded, 447 ms idle) |
| 5 | `GET /api/record` reads the store at most once per change of `deck.json`: once after a write, zero on a repeat with none. Writers keep a fresh read (ADR 0236 L5). | A test counting `deck.json` reads per request (before: 8). | 1 then 0 |
| 6 | Record calls stop stalling the daemon. | `bench-deck.mjs --record` (GET /api/record every 2 s, /api/health every 100 ms, 30 s), base and fix interleaved twice, one sitting, same copy, on the integrated tip. *practitioner: the same engineer's CPU profile: readDeck absent from the record's long stalls* | record median ≤ 0.5 x base and health max ≤ 0.5 x base (before 1057/1100 and 1479/1166 ms) |
| 7 | No reader's mutation of the shared parse reaches another reader: the record answer reads the deep-frozen snapshot, and every helper it calls only reads. | A route test over a frozen deck through each path (yellow head, ticket record, owed, idle with wakes, lanes): 200, no TypeError. | 5 paths green |

## 3. Findings

- `deck/store-core.mjs:147` `readDeck`: opens, `JSON.parse`s and `fromStored`s the whole store on every call; no cache. Writers mutate its result and call `writeDeck` (`store-core.mjs:321`).
- `deck/store-snapshot.mjs` `deckSnapshot()`: already a deep-frozen parse keyed on size, mtimeNs and inode of `deck.json` and `machine.json` (ADR 0236 L5). `repliesSince`, `ownerFilter`, `currentSeq`, `deckLanes` read it. The analyst's rejected "mtime memo" is this, with the inode the atomic rename changes.
- `deck/server-routes.mjs:595-616` the record route: its 8 reads are `recordFor`/`resumableRecordFor`, `yellowHeadOf` (`store-runs.mjs:691,727`), `listItems` (`:67`), `coPilotFor` (`:338`), `budgetFor` (`:396`), `lanesOf` (`lanes.mjs:176`), `listStoredRuns` inside `idleRecordOf` (`listen-idle.mjs:78`). `server-routes.mjs` is 799 lines and `store-runs.mjs` 795, against the 800-line facade bar: the handler moves out, it cannot grow.
- `deck/listen-idle.mjs:76`: `repliesSince(0, Infinity)` over every reply, then `ownerFilter` and `parkedTicketOf` (`store-tickets.mjs:56`) each `items.find` per reply: O(replies x items), the profiled ~280 ms remainder. Archiving shrinks both factors (4078 replies, 1633 items today); S2 profiles it after.
- `deck/store-archive.mjs:30` `ARCHIVE_DAYS = 30`; `keptIds` (`:114`) keeps open, notice, recent, and to a fixed point tickets named by `ticket`/`mergedInto`. It does not keep a closed item whose ticket is open. `daemon.mjs:248-258` runs it at start and every 24 h; its log line says "over a month old".
- `deck/server-tools.mjs:397-400` `deck_read` selects from `listItems()` only; the thread routes (`server-routes.mjs:182,209,258,482`) fall back to `archivedItem`.
- `scripts/bench-deck.mjs` measures press-to-refetch with `--root` per tree. The analysts' `probe-reply.mjs` and `recordload.mjs` are gone; spec 6 needs a `--record` mode.
- Live store probe, 2026-12-02 (read only): 1633 items, 212 open, 10 open tickets. Kept at 30 d 1633; at 1 d 536; at 1 d with the open-ticket rule 561.

**Live-store readers of closed items** (every `listItems()` / `deck.items` reader that can need a closed item):

| Reader | Needs | Covered by |
| --- | --- | --- |
| `landing.mjs:431` gate1 `resolvedAt` for a landing ticket | closed gate1 of an open ticket | open-ticket rule |
| `closing-report.mjs:191-259` `pilotClosesOf`, gate2 | closed threads of the landing ticket | open-ticket rule |
| `owed.mjs:25` `isReportOwed` | landed gate2 of an open ticket | open-ticket rule |
| `server-tools.mjs:490` gate1 of a record's ticket | gate1 of the run's ticket | open-ticket rule while open; archived after, as at 30 d |
| `server-tools.mjs:614-621` `stopReason` | user replies within 10 h | window 1 d > 10 h |
| `server-tools.mjs:397` `deck_read {id}` | any closed item | archive fallback (spec 2) |
| `view/history.mjs:30` home settled history | settled items | A1 |
| `server-routes.mjs:182,209,258,482` thread, answer, close | any item by id | `archivedItem` already |
| `archive.mjs:87` Archive page | live + months | unchanged |

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| `deck/record-answer.mjs` (new) | `recordAnswer(query, deck = deckSnapshot()) -> RecordAnswer` | the record route's body and its 8 reads, now one deck | in-process |
| `deck/store-archive.mjs` | `archiveOld({ now, writeLive })`, `archivedItem(id)` | the window, the open-ticket keep rule | local-substitutable (temp store dir) |
| `deck/store-snapshot.mjs` | `deckSnapshot()`, `snapshotParses()` | unchanged; the one shared parse | local-substitutable |

Deletion test: `listItems` survives (60 callers), unchanged. The record helpers keep their signatures and gain an optional `deck` last, as `storedTabFor` and `listStoredRuns` already take one.

## 4. Ubiquitous language

- **Live store**: `deck.json`, what every press reads and writes.
- **Archive window**: how long a closed item stays live, now 1 day.
- **Open-ticket rule**: a closed item stays while the ticket it names is open.
- **Snapshot**: `deckSnapshot()`'s deep-frozen parse, shared by readers until `deck.json` changes.
- **Record answer**: the JSON `GET /api/record` returns.

## 5. Locked decisions

- **L1** Readers of the record route share the snapshot; writers keep a fresh `readDeck()` (ADR 0236 L5). *Rejected:* a per-pass cache inside `readDeck` (the draft's mechanism): writers mutate what they read, so a writer that mutates then throws leaves a mutated deck for the rest of the pass, and a later writer in it stores the change. Also breaks ADR 0236 L5. See A2.
- **L2** One deck through the record answer: the route calls `recordAnswer(query)`, which takes `deckSnapshot()` once and passes it to every helper as an optional last argument. *Rejected:* changing `listItems()` to the snapshot: 60 callers, any that sorts or mutates would throw.
- **L3** The handler moves to `deck/record-answer.mjs`: `server-routes.mjs` sits at 799 of 800 lines.
- **L4** `ARCHIVE_DAYS` 30 → 1, pass cadence unchanged (24 h), so a closed item stays 1-2 days. *Rejected:* an hourly pass: more full-store rewrites for a smaller gain.
- **L5** The open-ticket rule joins `keptIds` (+25 items today). *Rejected:* teaching each reader `archivedItem`: four readers, each a new month-file read on a hot path.
- **L6** `deck_read {id}` falls back to `archivedItem` when the live store lacks the id (a found issue; build-now). It touches `server-tools.mjs`, which PR #186 owns: a 2-line additive hunk, rebased on #186.
- **L7** Spec 6's bar is read on the integrated tip: archive and one-parse each cut part of the record cost (the ~280 ms idle scan shrinks with the store). If S2's profile on an archived copy still shows `idleRecordOf` over 100 ms, S2 builds an id map in `ownerFilter`/`parkedTicketOf`, and no more.
- **L8** Grilling depth: forks (itm_5093f87022aa). Only a fork whose paths give materially different results is posted (A1); the rest are assumed and take the pilot's verdicts at the cut.
- The run's ADR is `docs/adr/0247-deck-store-speed.md`, amending ADR 0157 A1 (30 days) and citing ADR 0236 L5.

## 6. Assumed decisions

- **A1** Home's settled history ("Everything") shows only what is still live, 1-2 days; older items are on the Archive page. *Default:* accept. *Trade:* a 3-day-old item is one page further. *Rejected:* history reads month files per view, a disk read on every home render. Posted: itm_de4272e3d851. *User:* "Archive page holds older ones" (the default).
  Verdict: stands — user chose the default on itm_de4272e3d851
- **A2** Spec 5 replaces the draft's mechanism ("readDeck keeps its parse until the next microtask, dropped on writeDeck") with the existing snapshot for readers. *Default:* snapshot (L1, L2). *Trade:* covers the record route only, not `runs?live=1` or `items` (~100 ms each); in return no writer can see a stale or half-mutated deck, and repeat record calls parse zero times, not once. *Rejected:* the per-pass `readDeck` cache. Not posted (same user-visible results; L8).

red team:  S1 would have broken landing's gate1 `resolvedAt` and the closing report: a run's gate1 closes days before it lands. Added the open-ticket rule (L5) and the reader table. S2 would have failed the gate by growing `server-routes.mjs` past 800: added L3. A frozen snapshot through `owedThreadsOf`/`lanesFrom` would 500 on any in-place sort: spec 7 runs every path on a frozen deck. Spec 4's bar is tight: the analysts' 479-item copy gave 0.61-0.66 x; ours keeps 561.
  Verdict: stands — ADR 0236 L5: writers keep a fresh readDeck

## 7. Out of scope

An incremental store (per-item files, append log); refresh frequency and incremental loading (a separate analysis); `records` (1.58 MB, never archived); other read routes (`runs?live=1`, `items`); request logging (itm_efbb7f37a295).

## 8. Slices

Width 1; longest stem 2

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | A closed item leaves the live store after a day (walking skeleton) | 1, 2, 3, 4, 6 | `deck/store-archive.mjs`, `deck/daemon.mjs` (log line), `deck/server-tools.mjs` (`deck_read` fallback), `deck/test/store-archive.test.mjs`, `deck/test/store-archive-read.test.mjs`, `docs/adr/0247-deck-store-speed.md` (new) | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S1](slices/S1.md) |
| S2 | A record ask reads the store once | 5, 6, 7 | `deck/record-answer.mjs` (new), `deck/server-routes.mjs`, `deck/store-runs.mjs`, `deck/lanes.mjs`, `deck/listen-idle.mjs`, `deck/store-tickets.mjs` (L7 only), `deck/test/record-answer.test.mjs` (new), `scripts/bench-deck.mjs` (`--record`) | S1 (the archived store spec 6 and L7 are measured on) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S2](slices/S2.md) |

## 9. Acceptance evidence

1. Daemon log after a pass: "archived <n> closed items over a day old"; the live store holds ≤ 0.40 x its items; the id check finds 0 lost.
2. Home, a landed gate2's thread, a closing report and the Archive page show what they did; a 3-day-old item opens from the Archive page and from `deck_read`.
3. A press shows its result sooner: bench-deck press-to-refetch ≤ 0.70 x base, same sitting.
4. `pilot wait` and Stop hooks stop saying "not answering": bench-deck `--record` median and health max ≤ 0.5 x base.

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | | | | – | 1, 2, 3, 4, 6 |
| S2 | planned | | | | S1 | 5, 6, 7 |
| deck-store-speed | planned | feat/deck-store-speed | | | S1, S2 | 1-7 |
