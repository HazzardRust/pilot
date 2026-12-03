## Overview

- **What changes**: Rune gets ctrl+scroll zoom, a taskbar icon and a speed log read by `pilot speed`. Threads stop clipping buttons and rings. Thread arrows stay in one deck. A ⋯ menu replaces the right column. Tabs look like VS Code's. Inline thread titles become links. A gate check keeps a version off `main` without its Rune pin.
- **Why**: The user hit each rough edge in one sitting. Their Rune is a hand build from 30 November, because the installed 0.9.13 carries a 0.9.12 pin.
- **What you'll notice**: Browser-style zoom, an icon, no right column, VS Code tabs, nothing clipped, and `pilot speed` saying where a press spends its time.
- **Can it be undone**: Two-way door. Only two local files are new: the speed log and a zoom field. No store data changes.

## 1. Problem

The user, verbatim, in ticket itm_3dddd587846b: "can you make it so that ctrl+scroll zooms in and out out like the webpage ui? [...] add some sort of a symbol/thumbnail for the application so that it isnt just a blank application in the taskbar? [...] set up some logging for the system response speed - it still feels a bit slow [...] the "table" button at the bottom isnt fully rendered [...] when the title of the thread is too long, that body of text overlays the <D3> thread selector [...] when navigating through threads using those arrows, i want it to stay only within that decks threads [...] that section on the right side, with the open/all button and the "create" button, it takes up too much space and is ugly. why dont we hide it behind a 3 dots button that can sit in the top right, and get rid of that "items N" button [...] tabs [...] rounded cutout like vs code [...] i can navigate using tab and shift tab, but enter does nothing. [...] we need a general design rule for pill buttons to always have a little bit of a buffer". Line 12, a comment on the ticket: inline thread titles "slightly bold, or italic or something" (screenshot 193533: plain white text).

## 2. Spec

Lines 1-11 from the ticket, sharpened against the code; 12, 14 and 15 the user's comments; 13 a found issue (build-now rule). Bars marked *assumed* wait on §6.

| # | Behaviour | Evidence and bar |
| --- | --- | --- |
| 1 | Ctrl+wheel scales the whole UI through 50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200 %; Ctrl+= and Ctrl+- step, Ctrl+0 resets; the level survives a restart (A2). | Test: 3 notches up from 100 → 125, at 200 a further notch stays 200; prefs round-trip. Look: at 200 % on 1280×800 Reply is reachable by scrolling. |
| 2 | Rune's taskbar button and Alt+Tab show the deck's mark, the two cards of `deck/ui/favicon.svg` (A1). | Look: Rune running on Windows, taskbar and Alt+Tab at 100 % and 150 % display scale; `set_app_icon` returns Ok in 1 test; the mark visible in 2 places. |
| 3 | Each press writes one row to `~/.claude/pilot/rune-speed.jsonl`: `at`, `action`, `postMs`, `viewMs`, `healthMs`, `storeBytes`, `storeItems`; the file stays under 1 MB (A5). `pilot speed` prints p50, p95 and max of each timing over the last N rows. | Test: 10 presses on a scratch deck → 10 rows, every field present (`viewMs` null only past a 10 s timeout). Run: `pilot speed` on the user's real log prints one line per field. |
| 4 | The Table button's bottom edge and focus ring are whole at the end of a thread scrolled to its bottom. | Test: Table's rect bottom + 3 px ≤ the centre viewport's clip bottom. Look: a thread at its end. |
| 5 | The kind line ends in "…" before the `‹ D3 ›` nav and shows its whole text on hover. | Test at 800 px with a 120-char ticket title: `kind` right edge ≤ `nav` left edge. Look. |
| 6 | ‹ › and X/N walk only the open thread's own deck (tab), in Rune and the HTML page: 0 steps into another deck. | Test: two decks, from the last thread of D1 › is absent and N equals D1's thread count; the same for ‹ at the first. |
| 7 | A ⋯ button at the right end of the deck-tab row opens a menu holding Open/All, Create, Start/Resume/Close on an ended tab, and Weekly alerts (A3, A6); Escape or a press outside closes it; the right column is gone. | Test: no `strip` column in the tree; `menu-toggle` press shows `strip-toggle` and `strip-create`; Escape hides them. Look: the centre is 168 px wider at 1280. |
| 8 | No "Items N" control anywhere in Rune (A7). | Test: 0 nodes keyed `strip-items` on home or thread. |
| 9 | Tabs as VS Code's: a lighter band behind the strip; the selected tab filled with the page background, top corners rounded, joined to the body, no underline; unselected tabs unfilled, quiet ink; fonts unchanged. | Look beside screenshot 192651 in dark and light. Test: selected tab fill = body background ≠ band fill; selected tab has 0 bottom border. |
| 10 | Enter presses the control Tab focused. Built on base (7f28d5e7, ADR 0236 L2), absent from the user's build: 1 Enter = 1 press. | Existing test `tests/deck/nav.rs:243`; Look: QA's walkthrough on the feature build. Delivered to the user by 13. |
| 11 | A written rule: a pill keeps 4 px (its ring's 3 px reach + 1) clear inside any clip, and the centre viewport is inset on all four sides; Reply's ring and every pill near an edge draw whole. | Rule in `theme::control`'s doc and `deck/DESIGN.md` §3. Test: every focusable control's ring rect inside its clip on the thread screen, at 1280 and 800 wide. |
| 12 | A thread title the deck puts in place of an item id reads as a link to that thread (A4): link ink, pressable, opening the thread in the window. | Test: `titled` writes `[title](/thread/<id>)` with `[`, `]`, `\` escaped; Rune test: pressing the link opens that thread. Look: "From analysis Analysis: Rune response speed…" shows both of its 2 titles set off. |
| 13 | A plugin version reaches `main` only with its own Rune pin (A8). | Test: `pinCheck` refuses 0.9.13 with a 0.9.12 pin. Run: `node scripts/rune-pin.mjs check` exits 1 on `origin/main` today, 0 on the base. |
| 14 | Text typed into a thread's reply box is kept per thread for the session: leaving the thread, the thread closing, or a refresh, then coming back shows the same text; at most 20 threads' drafts are kept, the oldest dropped first (A10); a closed thread keeps its draft for Reopen (A11). | Test: type in thread A, open B, back to A → same text; A closes then reopens → same text; a 21st draft drops the oldest. Look: type, let the pilot close the thread, Reopen. |
| 15 | On a question, once an agent replies after the user's press, the options take a press again, in Rune and the HTML page; a gate's verdict lock is unchanged. | Test: a question with the user's press then a pilot message → 0 locked options; with the press last → all locked. Look: press an option, let the pilot reply, press another: it posts. |
| 16 | The coloured ribbon on each preview card is thinner (added after Gate 1, the user's words: "the coloured ribbons on the preview cards - they are too thick. make them a lil bit thinner"). | Look: Rune's card list before and after, side by side: the ribbon visibly thinner, its colour and position unchanged. Test: the ribbon's width is one named theme value, `ribbon`, 2 px (was `space::s2`, 4 px). Folded into S8 (owns `theme.json`); moves no locked decision. |

practitioner: a browser engineer — zoom steps are Chrome's levels and Ctrl+0 resets, as every browser does (spec 1).
practitioner: a performance engineer reads percentiles, not rows, from the real log on the user's machine (spec 3, `pilot speed`).
practitioner: a release engineer trusts the artefact the user runs, not the source: the pin check is measured on `origin/main` (spec 13), and the walkthrough runs a build of the feature tip.
practitioner: a desktop designer checks focus rings and clipping at the smallest supported width (800 px) as well as 1280 (spec 5, 11).

## 3. Findings

- **The user runs a stale build.** Installed `~/.claude/plugins/cache/pilot/pilot/0.9.13/deck/rune/release.json` pins 0.9.12, so `readPin` (`deck/rune-bin.mjs:55`) refuses it and `pilot deck` opens the page. `origin/main` got `plugin.json` 0.9.13 through PR #181 (chore/bump-0.9.13), not the release PR; the pin commit 661ab1f8 lives only on pilot-line branches. The running Rune is `C:\Users\jrylk\Projects\pilot\deck\rune\target\release\pilot-deck.exe`, built 12-02 14:33 from `c597959e` (11-30 10:16), before `cx.web_focus` (7f28d5e7, 11-30 18:32). Spec 10 and Reply's left ring (`tests/deck/nav.rs:325`) are already on the base.
- **Rune's framework** (`anomalyco/rune` at rev 7cba77c): `Cx::zoom(k)` is browser page zoom, set on every view run (`runtime/cx.rs:341`); `El::on_magnify` receives Ctrl+wheel off macOS (`input/canvas_input.rs:168`); `rune::set_app_icon(bytes)` sets taskbar and Alt+Tab icons, called before `run` (`platform/app_icon.rs:16`); `El::anchored` places a popover; `El::corners([..])` rounds per corner; rune-kit `Markdown::on_link`/`link_style` style and press links.
- `deck/rune/src/app.rs`: `view` sets `web_focus` and calls `layout::strips`; `center` builds the one scroll viewport with `.px(space::s2)` only, so its bottom has no ring room (spec 4). `mouse_nav` wraps the root.
- `deck/rune/src/layout.rs:597` `strips`: title bar (`window_drag`), then `content` = left side, centre, `regions::strip::draw` (144 px column, `strip.rs:214`).
- `deck/rune/src/regions/strip.rs`: Open/All, Items N (`:312`), Create flow, Start/Close asks, Weekly alerts.
- `deck/rune/src/regions/thread.rs:197-275`: the kind row wraps by part, but one part (the ticket standing) is a single unwrapped `text`, which overruns into `nav` (spec 5).
- `deck/ui/render-pages.mjs:399` `threadWalk(item, items, all)`: walks every open item of every deck; callers `deck/view/thread.mjs:44` and the HTML page `render-pages.mjs:384`. `tabFor` already resolves the thread's tab.
- `deck/view/thread.mjs:18` `titled`: ids → plain titles in markdown; the web deck's `withTitles` (`deck/ui/render-parts.mjs:216`) makes them `ref` links already; `archive-detail.mjs` also calls `titled`; `notifications.mjs:20` calls it for a plain-text line.
- **Draft loss** (spec 14): `app::visit` (`app.rs`) resets `s.regions.reply` to default whenever the thread id changes, so leaving a thread drops its draft; a thread that closes switches `deck/view/reply.mjs` `replyView` to `mode: 'reopen'` and `reply::draw` (`reply.rs:528`) draws no box, so the text vanishes from the screen. A live refresh alone keeps the draft (`reply.rs:3`). The web deck keeps no draft across pages (`deck/ui/js/reply.mjs`; no storage of it), so there is nothing to match: Rune leads.
- **Dead options** (spec 15), on the base and in c597959e alike: `deck/view/reply.mjs:24` and the page's `deck/ui/render-parts.mjs:336` lock every option while `chosenOf` (`deck/items.mjs:466`) names a press, and `chosenOf` reads only the user's newest message, so a pilot reply after the press leaves them locked. Rune draws a locked option like a live one (`reply.rs:555`) and `press` drops it (`reply.rs:323`). Lessons already unlock after an agent's reply (`reply.mjs:39`, `render-parts.mjs:404`).
- `deck/rune/src/regions/tabs.rs:125`: the selected tab is underlined (`border_sides`), unselected tabs quiet ink, all in the centre column's header.
- `deck/rune/src/theme.rs:379` `control`: ring `focus_ring(2.0, 1.0, …)` = 3 px reach. `prefs.rs`: `rune-deck.json` beside the store.
- `deck/health.mjs` `healthOf`: unauthenticated `GET /api/health`, already carries `rss`, `seq`.
- `scripts/rune-pin.mjs` (`pinRelease`, `releasePlan`), `scripts/test/rune-pin.test.mjs`, `.github/workflows/gate.yml` (PRs into `main` run `npm test`).

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| `app::zoom` | `zoom_step(level: f32, dir: i32) -> f32`; `Prefs.zoom` | the level table, clamping, Ctrl keys, wheel | in-process |
| `speed` (Rust) | `speed::pressed(action)`, `speed::answered(key)`, `speed::viewed()`, `speed::write_row(dir, &Row)` | timing, health probe, rotation | local-substitutable (file dir injected) |
| `deck/speed-summary.mjs` | `summarise(rows) -> { field: {p50,p95,max} }` | percentile maths, row parsing | in-process |
| `threadWalk` | `threadWalk(item, items, all, sameDeck)` | the deck filter | in-process |
| `titled` | `titled(text, items) -> markdown` | escaping, link form | in-process |
| `theme::control` / `theme::RING_ROOM` | the pill rule | ring reach + 1 | in-process |
| `strip::menu` | `strip::draw` as a popover anchored to `menu-toggle` | open/close state in `strip::Local` | in-process |
| `pinCheck` | `pinCheck({ version, pin }) -> problems[]`; CLI `rune-pin.mjs check` | version vs pin | in-process |

Deletion test: `strip::Local`'s new `open` flag folds into the existing `Local` (no new module); `zoom` is a function and a prefs field, not a module. No fold slice: no shallow module stands between these changes.

## 4. Ubiquitous language

- **Speed row**: one JSONL line per press in `rune-speed.jsonl`.
- **Ring room**: the 4 px a pill keeps clear inside any clip.
- **Deck walk**: ‹ › and X/N over one deck's threads.
- **Menu** (Rune): the ⋯ popover holding the old right column.
- **Pin**: `deck/rune/release.json`'s version, tag and hashes (ADR 0224).

None is lasting beyond this run; GLOSSARY.md unchanged.

## 5. Locked decisions

ADR 0246 (`docs/adr/0246-rune-polish.md`, S1).

- **L1** Zoom is Rune's `cx.zoom`, never a scale of our own tokens. Rejected: multiplying `theme.json` sizes (every region re-laid by hand).
- **L2** The speed row is written by Rune, the only process that sees a press and the view it caused; store bytes and items come from `/api/health`. Rejected: the daemon logging POSTs (cannot see change-to-view); Rune reading `deck.json` (ADR 0206 L1).
- **L3** `threadWalk` takes the deck filter, so Rune and the HTML page walk alike. Rejected: filtering in `threadView` only (the page would differ).
- **L4** The pill rule lives in `theme.rs` beside `control` and in `deck/DESIGN.md` §3; the centre viewport insets all sides by `RING_ROOM`. Rejected: per-button margins (54 press sites, ADR 0236's rejected `on_key` per control).
- **L5** The menu reuses `strip::draw`'s controls in an anchored popover; no control's post changes. Rejected: a native OS menu (Create's name field cannot live in one).
- **L6** Spec 10 gets no code slice: it is on the base; it reaches the user through spec 13 and QA's build.
- **L7** The pin check runs only on PRs into `main` (`github.base_ref == 'main'`). Rejected: in `npm test` everywhere (every branch cut between a bump and its pin goes red for ~8 minutes).
- **L8** Grilling depth is forks (itm_4dad5306b3a5): only decisions whose paths look visibly different reach the user (A3, A4, A5); the rest stand assumed to Gate 1.

## 6. Assumed decisions

- **A1** The icon is `deck/ui/favicon.svg`'s two cards as a 256 px PNG (`deck/rune/assets/icon.png`) set by `rune::set_app_icon`. Trades away a purpose-drawn mark. Rejected: a new design (no brief for it).
  Verdict: stands
- **A2** Zoom is one level for the window, remembered in `rune-deck.json`. Trades away per-screen zoom. Rejected: not remembered (a browser remembers).
  Verdict: stands
- **A3** ⋯ sits at the title bar's right end, before the caption buttons. Trades away keeping the title bar drag-only. Rejected: the tab row's right end (shares `tabs.rs` with spec 9). Asked: itm_d7d0269cfa30. User answered: "just put it at the top right - the main body is going to take up the entire right side now. infact it can go on the same line as the deck tabs." (overrides the default; with the pilot).
  Verdict: overturned: the user chose the right end of the deck-tab row over the title bar (itm_d7d0269cfa30); overridden: it shares the tab row's width, so many open decks shrink the tabs sooner
- **A4** An inline thread title is a link (link ink, opens the thread), as the web deck's `ref` already is. Trades away a quieter look. Rejected: bold or italic (italic already marks evidence lines in bodies). Asked: itm_c45c8d6e2c12. User answered **Link** (the default).
  Verdict: stands — the user picked Link (itm_c45c8d6e2c12)
- **A5** The speed log is always on, rotated to `rune-speed.1.jsonl` past 1 MB. Trades away an opt-in. Rejected: `RUNE_SPEED=1` (the slowness would go unrecorded). Asked: itm_f5df0a29a4a9. User answered Opt-in, then **always on** after the pilot's pushback: the default stands.
  Verdict: stands — the user answered always on after first choosing Opt-in (itm_f5df0a29a4a9)
- **A6** Weekly alerts and Start/Resume/Close go into the menu with Open/All and Create. Trades away one-press reach. Rejected: keeping a narrower column.
  Verdict: stands
- **A7** The items screen stays, reached by `--open screen=items`; only its button goes. Rejected: deleting the screen (out of the ask).
  Verdict: stands
- **A8** Spec 13 is a gate check, not a fix of the installed 0.9.13: an install at the same version will not refresh, so the user sees Rune again from 0.9.14, or from a build of the feature tip. Rejected: fetching the pin from the network (ADR 0224 L1).
  Verdict: stands — the installed 0.9.13 stays unfixed; recorded as a human step
- **A10** Drafts live in memory for the session, at most 20 threads, the least recently touched dropped first; never written to disk (`reply.rs:5`). Trades away a draft surviving a restart. Rejected: `rune-deck.json` (message text on disk, which prefs forbid).
  Verdict: stands — the user asked for session-long and bounded, oldest first
- **A11** A closed thread shows its kept draft under Reopen, read-only, and Reopen puts it back in the box. Trades away a clean closed view. Rejected: hiding it until Reopen (the user would think it lost).
  Verdict: stands
- **A9** A pinned taskbar shortcut with Rune closed keeps the generic icon (no exe icon resource). Rejected: a `winres` build dependency.
  Verdict: stands — the user asked for the taskbar while it runs

## 7. Out of scope

Why the system feels slow (itm_a27ba2f62ad0; proposals itm_5d4921653780, itm_e2f0cea61070); the 250 ms covered-window draw (`covered_draw.rs:14`, by design); the HTML deck's look; macOS/Linux icon checks.

## 8. Slices

Width 5; longest stem 3

| Slice | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- |
| S1 A version reaches main only with its pin (walking skeleton) | 10, 13 | `scripts/rune-pin.mjs`, `scripts/test/rune-pin.test.mjs`, `.github/workflows/gate.yml`, `docs/adr/0246-rune-polish.md` | – | typescript, security | [S1](slices/S1.md) |
| S2 The window zooms and shows the deck's mark | 1, 2 | `deck/rune/src/app.rs`, `deck/rune/src/prefs.rs`, `deck/rune/src/main.rs`, `deck/rune/assets/icon.png`, `deck/rune/tests/deck/nav.rs`, `deck/rune/tests/deck/startup.rs` | – | rust | [S2](slices/S2.md) |
| S3 Each press writes a speed row | 3 | `deck/rune/src/speed.rs`, `deck/rune/src/lib.rs`, `deck/rune/src/act.rs`, `deck/rune/src/live.rs`, `deck/health.mjs`, `deck/rune/tests/deck/live.rs`, `deck/test/health-root.test.mjs` | – | rust, security | [S3](slices/S3.md) |
| S4 `pilot speed` prints percentiles | 3 | `deck/speed-summary.mjs`, `bin/pilot.mjs`, `deck/test/speed-summary.test.mjs` | S3 (speed row shape) | typescript, security | [S4](slices/S4.md) |
| S5 Nothing in a thread is clipped, overrun or lost | 4, 5, 11, 14 | `deck/rune/src/app.rs`, `deck/rune/src/theme.rs`, `deck/DESIGN.md`, `deck/rune/src/regions/thread.rs`, `deck/rune/src/regions/reply.rs`, `deck/rune/tests/deck/nav.rs`, `deck/rune/tests/deck/thread.rs`, `deck/rune/tests/deck/reply.rs` | S2 (`app.rs`, `nav.rs`) | rust | [S5](slices/S5.md) |
| S6 Thread arrows stay in one deck; options unlock after a reply | 6, 15 | `deck/ui/render-pages.mjs`, `deck/view/thread.mjs`, `deck/test/view-thread.test.mjs`, `deck/items.mjs`, `deck/view/reply.mjs`, `deck/ui/render-parts.mjs`, `deck/test/view-reply.test.mjs` | – | typescript | [S6](slices/S6.md) |
| S7 The right column becomes a ⋯ menu | 7, 8 | `deck/rune/src/regions/strip.rs`, `deck/rune/src/layout.rs`, `deck/rune/src/regions/tabs.rs`, `deck/rune/tests/deck/strip.rs` | – | rust | [S7](slices/S7.md) |
| S8 Tabs look like VS Code's; thinner card ribbon | 9, 16 | `deck/rune/src/regions/tabs.rs`, `deck/rune/theme.json`, `deck/rune/tests/deck/header.rs`, `deck/rune/src/regions/queue.rs`, `deck/rune/tests/deck/queue.rs` | S5 (`theme.rs` tokens), S7 (`tabs.rs`) | rust | [S8](slices/S8.md) |
| S9 Inline titles are thread links | 12 | `deck/view/thread.mjs`, `deck/view/notifications.mjs`, `deck/archive-detail.mjs`, `deck/rune/src/theme.rs`, `deck/rune/tests/deck/thread.rs`, `deck/test/view-thread.test.mjs` | S6 (`thread.mjs`, `view-thread.test.mjs`), S5 (`theme.rs`, `tests/deck/thread.rs`) | typescript, rust | [S9](slices/S9.md) |
| S10 The side area and icon bar keep ring room (added) | 11 | `deck/rune/src/layout.rs`, `deck/rune/tests/deck/nav.rs` | S5, S7 | rust | [S10](slices/S10.md) |
| S11 The kind line holds at 800 px in the real window (added) | 5 | `deck/rune/src/regions/thread.rs`, `deck/rune/src/regions/reply.rs`, `deck/rune/tests/deck/thread.rs` | S9 | rust | [S11](slices/S11.md) |

Lanes: at most 5 at once (the yellow budget is 8 with the co-pilot); width 5 fits. Ready first: S1, S2, S3, S6, S7, by risk S3 (two processes), S7 (layout), S2, S6, S1.

red team: the first cut had 11 slices at width 7, over the 5 lanes the budget allows: the icon folded into the zoom slice (both window-level, `main.rs` and `app.rs`) and the kind line into the clipping slice (both the thread screen's layout). Spec 15 folds into S6, the other deck-view JS slice, rather than a tenth slice at width 6. Spec 14 needs `app::visit` (`app.rs`, S2 and S5's): a slice of its own after S5 made width 6, so it folds into S5, the thread screen's slice. S2 and S5 both edit `app.rs` and `nav.rs` (zoom in `view`, inset in `center`): serialised. S9 and S6 both edit `deck/view/thread.mjs`: serialised. Every new Rust test module would edit `tests/deck/main.rs`, shared by all Rust slices: each slice adds to an existing test module instead (S2 `nav.rs`/`startup.rs`, S3 `live.rs`, S5/S9 `thread.rs`, S7 `strip.rs`, S8 `header.rs`). S3's `lib.rs` (`mod speed`) is the only `lib.rs` edit. S8 may need a band colour token in `theme.rs`: after S5. A3's answer puts ⋯ in the tab row (`tabs.rs`): S8 after S7. `notifications.mjs` calls `titled` for plain text: S9 keeps it plain (a markdown link there would print brackets). A Rune release build starves the live deck: brief.md says low priority.

## 9. Acceptance evidence

In the order the user meets it, on a build of `feat/rune-polish`: the taskbar shows the two cards (2); the right column is gone and ⋯ opens the menu, no Items N (7, 8); the tabs read as VS Code's beside screenshot 192651 (9); Ctrl+scroll zooms and Ctrl+0 resets, kept after a restart (1); a thread: the kind line ends in "…" before ‹ D3 › (5), › stops at the deck's last thread (6), an inline title is a link that opens its thread (12), the Table button and every ring are whole, Tab then Enter presses Reply (4, 11, 10); a half-typed reply survives leaving the thread and its close (14); after the pilot replies to a press, another option posts (15); `pilot speed` prints the presses just made (3); `node scripts/rune-pin.mjs check` on `origin/main` names the 0.9.12 pin (13).

## 10. Status

Human step: the installed 0.9.13 will not refresh at the same version, so the user sees the new Rune from QA's build of the feature tip, or after the release PR with the pin is merged and the plugin reinstalled.

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | | | | – | 10, 13 |
| S2 | planned | | | | – | 1, 2 |
| S3 | planned | | | | – | 3 |
| S4 | planned | | | | S3 | 3 |
| S5 | planned | | | | S2 | 4, 5, 11, 14 |
| S6 | planned | | | | – | 6, 15 |
| S7 | planned | | | | – | 7, 8 |
| S8 | planned | | | | S5, S7 | 9, 16 |
| S9 | planned | | | | S6, S5 | 12 |
| S10 | planned (added) | | | | S5, S7 | 11 |
| S11 | planned (added) | | | | S9 | 5 |
| rune-polish | planned | feat/rune-polish | | | S1-S9 | 1-16 |
