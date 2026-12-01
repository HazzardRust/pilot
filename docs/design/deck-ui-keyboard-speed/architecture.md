# deck-ui-keyboard-speed: Enter presses, long lines end in "…", the deck answers fast, reports clear in one press

Feature `deck-ui-keyboard-speed` · ticket `itm_5af1c841b6bc` · branch `design/deck-ui-keyboard-speed` from `origin/hazzardrust-pilot` be3c77e9 ·
merge: none (no other red ticket) · grilling depth: forks (`itm_d771ff654192`, the user) · spec 1-7 agreed by main · builds on ADR 0206 (the Rune view), 0220, 0148

## Overview

- **What changes**: In Rune, Enter presses the focused button and focus rings draw whole. Long tab names and card lines end in "…", and a crowded tab strip wraps onto a second line. The daemon parses its 6 MB store once per change, not once per caller. A sent reply shows at once. "Hide all", at the top of the list, clears closing reports in either deck.
- **Why**: "pressing enter does nothing", "bad stuff is happening when lines get too long", "why is the deck acting so slow", "when i press the reply button, it takes a solid second for the text to appear".
- **What you'll notice**: Tab then Enter works. A reply appears the moment you press. The deck refreshes in well under half a second with five agents waiting, where today it takes about 3 s.
- **Can it be undone**: Yes, by reverting the feature PR. No stored record changes shape. Hidden report ids stay in each client's own prefs.

## 1. Problem

The user, in the Rune window: Tab moves focus but Enter does nothing. Long text overlays its neighbour ("D3 Fundamentalist" over the next tab). The status card's feature line is cut off abruptly, where they want "…" written down as a design rule. Reply's focus highlight is clipped on its left. The deck and the UI feel slow, and a reply takes "a solid second" to appear ("it could be the server ... i think we need to selectively cache better maybe"). There is no button to clear all closing reports, as there is for notifications.

## 2. Spec

| # | Behaviour | Evidence | Bar |
| --- | --- | --- | --- |
| 1 | Enter presses the control Tab focused, as a click does: Reply, Done, a deck tab, a strip button, Mark all seen. | Rune test: focus each, send Return, see its press. | 5 of 5 kinds |
| 1b | Enter in the reply text box still adds a newline and sends nothing. *(implied)* | Rune test: Return in the input. The text stays, and nothing is posted. | 0 posts |
| 2 | A deck tab's label never covers its neighbour. A long name ends in "…" (rule of spec 7). | Rune test with "D3 Fundamentalist" and 4 other tabs, at 1280 and 800 px: each tab's rect ends before the next one starts. | 0 overlaps at both widths |
| 3 | Every focus ring draws whole, Reply first. | Rune test: Reply's ring rect (the control plus 3 px) lies inside the body's clip rect. Looked at in QA. | 0 px clipped |
| 4 | The slow deck's cause is measured and fixed. The view and every parked wait read one parsed store per change. | `bench-deck` before/after on a copy of the real store (1392 items, 6.25 MB) and a parse-count test. *practitioner: a Node performance engineer, who profiles first (`--cpu-prof`) and fixes the top frame* | (a) view GET median ≤ 70 ms (was 356); (b) press-to-refetch with 5 parked waits ≤ 400 ms (was 2842); (c) 1 parse per change for 1 view + 5 waits (was 6 + 5) |
| 4a | Pressing Reply shows the sent text in the thread at once, marked as sending, until the deck's copy replaces it. A refused send removes it and keeps the text in the box. | Rune test: the text is in the first frame after the press, and is gone and back in the box on a refusal. Timed in QA. *practitioner: a UI engineer's optimistic update* | ≤ 1 frame |
| 5 | One "Hide all" in the closing reports pane hides every listed report, in Rune and in the HTML deck. Other items and notices stay. | A test per client with 3 reports listed: 0 after one press, and the notice count unchanged. | 3 → 0 |
| 6 | A line too long for its card ends in "…", the status card's feature line and selector first. Widening shows more. | Rune test: at a 170 px pane, "Fundamentalist judges extensibility" ends in "…"; at 400 px it shows whole. | both widths |
| 7 | `deck/DESIGN.md` §3 carries the one-line truncation rule, and lines 2 and 6 follow it. | A read of DESIGN.md. Its §5 gap row is updated. *practitioner: a design-system owner, the rule before the fix* | 1 rule, cited by S4 |

Cannot mean here: an HTTP or browser cache. The time goes to server-side parsing, not transfer (the view is 13 KB).

## 3. Findings

- **Enter.** Rune presses a focused button on Space only. Return goes to the window's default button unless `cx.web_focus()` is on (rune 7cba77c `runtime/input/focus.rs:135-149`, `runtime/cx.rs:253-261`). The deck sets `tab_visits_controls(true)` (`deck/rune/src/app.rs:311`) and never calls `web_focus`. Text fields decide Return themselves (`focus.rs:146`).
- **Tabs overflow.** `regions/tabs.rs:129-147`: a `row()` of `theme::control(row())` tabs with plain `text`. There is no `.truncate()`, no bounded width and no shrink. Rune's `El::truncate()` (`el/text.rs:303`) needs a bounded width, as in `layout.rs:439` (`.truncate().grow(1.0)`).
- **Ring clip.** `theme::control` draws `focus_ring(2.0, 1.0, primary)`, so 3 px fall outside the box (`theme.rs:374-381`). The centre body is a scroll `col` with no horizontal pad (`app.rs:428-437`), so it clips anything at x=0. Reply's row starts there (`reply.rs:638-646`).
- **Status line.** `regions/status.rs:274-293` (feature line) and `:165` (selector) are plain text. The pane clips hard (`layout.rs:448`, `clip_soft(s0)`). There is no ellipsis helper of our own. Ten sites already call rune's `.truncate()` directly.
- **Speed: measured** (scratch daemon from this base, a copy of the real store, 1392 items):
  - `--cpu-prof` over 40 view+reply pairs: `readDeck` (`deck/store-core.mjs:140`), its file read, `store-codec` path decoding and `node:path` make up about 90% of non-idle CPU.
  - One view build: `view/reads.mjs` calls `readDeck` 6 times through `currentSeq`, `listItems`, `listStoredRuns`, `listDeckNumbers`, `listAdded` and `deckLanes`, about 43 ms each, 258 ms in all. `viewOf` itself takes 33 ms.
  - A reply parses 2-3 times and writes once (`server-routes.mjs:253`, `store-items.mjs:289-330`).
  - Every parked wait re-parses on each change (`server-wait.mjs:686` → `repliesSince`, `store-runs.mjs:93`).
  - Medians: view 356 ms; reply 573 ms; press-to-refetch 1086 ms with 0 waits and 2842 ms with 5.
  - The user's live deck answered three view GETs in 2.0-4.9 s under load.
  - Raw `JSON.parse` is 24 ms, a whole `readDeck` 53 ms, and `structuredClone` of the deck 24 ms, so a clone-per-read cache saves under half.
  - Scripts: `scratchpad/bench.mjs` and `probe.mjs` (notes.md).
- **Reply path.** The post runs off the UI thread (`act.rs:96`). The text shows only after POST, then `changed`, then a full view GET (`live.rs:197`). There is no local echo. The box empties on the 303 (`reply.rs:403-424`).
- **Reports.** A report's × is local to each client: Rune `prefs.hidden_reports` (`regions/reports.rs:32-39`), HTML `localStorage deck.hiddenReports` (`ui/js/notifications.mjs:86-109`, deck-polish A4). A report is a record (ADR 0148). No bulk hide exists. Mark all seen is the model (`regions/notifications.rs:218-229`, `ui/render-rail.mjs:391`).
- **Bars.** Deck files are capped at 800 lines (`deck/test/facades.test.mjs`): `store-core.mjs` 786, `store-runs.mjs` 799, `server-wait.mjs` 799, `server-routes.mjs` 799.
- **Design file.** `deck/DESIGN.md` ("Deck design rules", both decks) is the file the user meant.

### Seams

Deletion test:
- Deleting a snapshot module brings "parse the store again" back into six listers and every wait, which is today's cost, so it earns its keep.
- `theme::control` already folds focus, hover and the ring for 34 sites, and stays.
- No fold of existing code is needed, so there is no fold slice.

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| `deck/store-snapshot.mjs` (new) | `deckSnapshot() -> Readonly<Deck>`; `snapshotParses() -> number` (test counter) | stat key (size, mtimeMs, ino), parse, deep freeze, reuse | local-substitutable (a scratch store dir) |
| `deck/view/reads.mjs` | `readDeck() -> Reads` (unchanged shape) | one snapshot for every field | in-process |
| Rune `app::view` | `Runtime::new(State, app::view, ..)` frames | `web_focus`, the body's ring inset | in-process (Runtime harness) |
| Rune `regions::reply` | `Local::echo() -> Option<&str>`, `reply::draw` | the sending echo | in-process |
| Rune `regions::reports` | `hide_all(prefs, ids)`, `reports::draw` | bulk hide | in-process |
| HTML `ui/js/notifications.mjs` | `hideReports(ids)` | bulk hide into `deck.hiddenReports` | local-substitutable (DOM shim) |

## 4. Ubiquitous language

- **Snapshot**: the store parsed once, deep-frozen, shared by readers until the file's stat changes.
- **Echo**: the sent reply drawn locally before the deck's copy arrives.
- **One-line rule**: text that may not wrap ends in "…" inside a bounded width (`.truncate()` beside `.grow(1.0).min_w(0.0)`).
- **Hide all**: the local, per-client hide of every listed closing report.

## 5. Locked decisions

The run's ADR is `docs/adr/0236-deck-ui-keyboard-speed.md` (S1). The landing numbers it.

- **L1 Grilling depth: forks** (the user, `itm_d771ff654192`).
- **L2 Enter is Rune's `cx.web_focus()`**, set on every run of the view, as its docs require. Rejected: an `on_key` per control (54 press sites), and `default_button` (one per window).
- **L3 The ring is kept whole by insetting the body's content by the ring's extent** (3 px, covered by the existing `space::s2`, 4 px). Rejected: an inset ring (negative offset), which changes the look of every control.
- **L4 Truncation is rune's `.truncate()` in a bounded width**, the codebase's existing pattern (10 sites). No helper of our own.
- **L5 The snapshot lives in a new module.** `store-core.mjs` sits at 786 of 800 lines. Writers keep a fresh `readDeck()`, because they mutate what they read.
- **L6 Line 4's numbers come from one bench**, `scripts/bench-deck.mjs`, run on a copy of the store. Rejected: timings by hand.

## 6. Assumed decisions

- **A1 "Hide all" is local to each client** (spec 5), like today's ×. Tradeoff: hiding in Rune leaves the HTML deck's list as it was. Rejected: a store-side hidden mark (a route and a write, about 2 slices more). Posted `itm_e65a6fa1a486`; answer "This window only (default)", the default as written.
  Verdict: stands — the user's answer on itm_e65a6fa1a486
- **A2 QA runs the feat-branch Rune build against a scratch deck seeded with a copy of the user's store.** Tradeoff: a second window, not the everyday one. Rejected: the live deck on 4321, which QA would write into. Posted `itm_30caa2b532e6`; answer "Scratch deck, copy of my store (default)", the default as written.
  Verdict: stands — the user's answer on itm_30caa2b532e6
- **A3 The speed fix is a stat-keyed, deep-frozen shared snapshot**, read by the view and the waits. Tradeoff: a reader that mutates what it reads now throws (strict mode), so the view's regions and `repliesSince` must stay pure. The suite exercises them. Rejected: a clone per read (saves under half, since a clone is 24 ms against a 53 ms read) and screen-scoped view regions (the build is only 33 ms). The architect's, by main's word.
  Verdict: stands — measured cause; files disjoint from the release run
- **A4 Reply shows at once through a local echo in Rune**, rather than relying on a faster server alone. Tradeoff: an echo that the deck later refuses is withdrawn on screen. Rejected: server speed only, which still leaves about 300 ms. The architect's, by main's word.
  Verdict: stands — the user's own example, text at once on Reply

## 7. Out of scope

- Why the first change fired 5 events with 5 waits (seen once, not reproduced).
- The writers' own full parse, and the store's size.
- The HTML deck's keyboard behaviour.
- Rune frame cost.
- The stale DESIGN.md §5 row "Tab and Shift+Tab" past this run's rule.
- Files of the release-on-version-bump run (`.github/workflows/rune-release.yml`, `scripts/rune-pin.mjs`, `docs/OPERATING.md`, ADR 0235): none is touched.

## 8. Slices

Width 6; longest stem 1

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | The view and the waits read one parsed store (walking skeleton) | 4 | `deck/store-snapshot.mjs` (new), `deck/view/reads.mjs`, `deck/store-runs.mjs`, `deck/store-core.mjs` (exports), `scripts/bench-deck.mjs` (new), `deck/test/store-snapshot.test.mjs` (new), `docs/adr/0236-deck-ui-keyboard-speed.md` (new) | – | `pilot:typescript-reviewer` | [S1](slices/S1.md) |
| S2 | A sent reply shows at once | 4a | `deck/rune/src/regions/reply.rs`, `deck/rune/src/regions/thread.rs`, `deck/rune/tests/deck/reply.rs` | – | `pilot:rust-reviewer` | [S2](slices/S2.md) |
| S3 | Enter presses the focused control, and its ring draws whole | 1, 1b, 3 | `deck/rune/src/app.rs`, `deck/rune/tests/deck/nav.rs` | – | `pilot:rust-reviewer` | [S3](slices/S3.md) |
| S4 | Long lines end in "…", by a written rule | 2, 6, 7 | `deck/DESIGN.md`, `deck/rune/src/regions/tabs.rs`, `deck/rune/src/regions/status.rs`, `deck/rune/tests/deck/header.rs`, `deck/rune/tests/deck/status.rs` | – | `pilot:rust-reviewer` | [S4](slices/S4.md) |
| S5 | Hide all closing reports in the Rune deck | 5 | `deck/rune/src/regions/reports.rs`, `deck/rune/tests/deck/agents_reports.rs` | – | `pilot:rust-reviewer` | [S5](slices/S5.md) |
| S6 | Hide all closing reports in the HTML deck | 5 | `deck/ui/js/notifications.mjs`, `deck/ui/render-rail.mjs`, `deck/test/notifications.test.mjs` | – | `pilot:typescript-reviewer` | [S6](slices/S6.md) |

The ticket estimated 7 slices; this is 6. Ring and Enter share `app.rs` and one test file, so they are one slice.
*red team:*
- S3 and S2 first both needed `app.rs`, to pass the thread to reply. S2 now keeps the echo inside reply's and thread's own state, and `app.rs` is S3's alone (S2 Prohibited).
- `store-runs.mjs` is at 799/800, so S1 may make line-neutral swaps only there. `deckLanes` and `repliesSince` swap `readDeck()` for `deckSnapshot()`, with the import merged into an existing line.
- `web_focus` makes a clicked button take focus, so after Reply the focus leaves the box. S3 behaviour 3 pins where focus goes.
- No view region sorts `reads.items` in place: checked in `view/*.mjs` and `tabs.mjs`. They sort copies, and `tabs.mjs` pushes only into its own arrays.

## 9. Acceptance evidence

QA (A2): the feat build's Rune window on a scratch deck seeded from a copy of the user's store, with 5 `pilot wait --as qa` parked:

1. Tab to Reply, Done, a deck tab, a strip button and Mark all seen: Enter presses each. Enter in the box adds a line (1, 1b).
2. Reply's focus ring is whole on its left (3).
3. A tab named "D3 Fundamentalist" beside 4 others, at full and narrow width: no overlap, and "…" where it is cut (2).
4. Status pane at its minimum: the feature line ends in "…". Widened, it shows whole (6). DESIGN.md §3 reads the rule (7).
5. Press Reply: the text is there at once (4a). `node scripts/bench-deck.mjs` prints the three bars against their before (4).
6. Hide all in Rune's reports pane, then in the HTML deck's: each list empties, and notices stay (5).

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | | | | – | 4 |
| S2 | planned | | | | – | 4a |
| S3 | planned | | | | – | 1, 1b, 3 |
| S4 | planned | | | | – | 2, 6, 7 |
| S5 | planned | | | | – | 5 |
| S6 | planned | | | | – | 5 |
| deck-ui-keyboard-speed | planned | feat/deck-ui-keyboard-speed | | | S1-S6 | 1-7 |
