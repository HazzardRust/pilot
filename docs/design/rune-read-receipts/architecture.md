# rune-read-receipts: Rune shows read receipts, T+ times, thread keys, a fixed thread head and the home fold

Ticket `itm_815bddb7d443` (merged `itm_1a1c91c67f39`) · Base: hazzardrust-pilot (d4e27341) · ADR NNNN

## Overview

- **What changes**: The desktop deck shows who has read each of your replies, marks the recommended answer on home cards, and lists threads waiting behind other tickets. Times read as time since sent, the thread bar stays put, and Ctrl+Enter sends.
- **Why**: "I never see read receipts", the times look like another timezone, and the recommended option is hard to spot.
- **What you'll notice**: "Seen by pilot" under your replies, "T+4m" ages, Ctrl+, and Ctrl+. to step threads, and Enter making a new line in both boxes.
- **Can it be undone**: two-way door; a revert restores today's desktop deck, and stored threads are not changed.

## 1. Problem

In Rune the user never sees a read receipt, so cannot tell whether the pilot or a crew agent has read what they
wrote. Times show as UTC `HH:MM` on a +1000 machine, so they read as some other timezone. On a home card the
recommended option does not stand out from the others. The thread composer and the chat card send differently: Enter
sends in chat, only the button sends in a thread. Scrolling a long thread takes away its status bar and arrows. A
thread folded behind another ticket is on the HTML home and nowhere on Rune's.

## 2. Spec

| # | Behaviour | Evidence and bar |
| --- | --- | --- |
| 1 | `threadView` carries `seen: { by, at }` on each user message with `deliveredAt`: `by` the delivered kinds filtered by `OWNER_KINDS`, `at` the `deliveredAt`; an undelivered reply carries none. | Node test: `{by:["pilot"], at}` for a delivered reply; no `seen` without `deliveredAt`; an unknown kind dropped (3 asserts). |
| 2 | `chatView` carries the same `seen` on its user messages. | The same 3 asserts over `chatView`. |
| 3 | Rune's thread draws "Seen by <kind> · <time>" under each user message with `seen`, "Seen by qa and pilot" for two kinds, as `renderSeenBy` words it. | Rune test over a seeded scratch deck: 1 drawn text starting "Seen by"; red before. |
| 4 | Rune's chat draws the same under each user message. | The same Rune test over the chat region; red before. |
| 5 | Seen live: a delivered reply in a thread and in the chat shows its receipt in a Rune window. | Two screenshots, the QA build on a scratch deck (L8). |
| 6 | Every time Rune draws (thread kind line, messages, receipts, chat, home cards, state lines) reads T+ elapsed since it was sent; the whole stamp on hover. practitioner: chat-app designer — a relative time keeps the exact stamp a hover away. | Rune test: a message 4 min before now reads "T+4m"; 0 texts matching `^\d\d:\d\d$` drawn; stale by at most 30 s (the poll wake). |
| 7 | With a thread open, Ctrl+, presses ‹ and Ctrl+. presses ›, from the reply box too. | Rune test: each key opens the neighbouring thread (2 asserts); live in a Rune window. |
| 8 | Neither key does anything with no thread open or at an end with no neighbour. | Rune test: at the first thread and on home, zero query changes over both keys. |
| 9 | The thread head (state, ‹ code ›, X/N, back) stays on screen while the thread scrolls. | Rune test: a 60-message thread scrolled to its end, the head's rect within the window; a look. |
| 10 | A home card marks its recommended option "(recommended)", on that option only. | Node test: `recommended` true on exactly one of three options; Rune test: one mark, keyed to that option. |
| 11 | In a thread's reply box Ctrl+Enter sends; Enter still adds a new line. | Rune test: Ctrl+Enter posts 1 `Action::Reply`; Enter posts 0 and the draft holds "\n". |
| 12 | In the chat card Ctrl+Enter sends; Enter adds a new line, as in a thread (A1). | The same over the chat; Enter posts 0. |
| 13 | Hovering Reply or Send shows "Ctrl+Enter". practitioner: desktop UI designer — the keybind lives in the button's tooltip. | Rune test reads both buttons' help texts, two of two holding it; a screenshot of each hover. |
| 14 | `queueView` returns the fold, `foldedOf` over the cards' scope, each as a card, with its summary words from the HTML renderer. | Node test: one live red ticket, one queued, a question naming the queued one: it is in `folded` for run null and for the repo; red today. |
| 15 | Rune draws the fold under the cards, shut and counted ("<n> waiting on other tickets"); "Nothing is waiting on you." only when cards and fold are both empty. | Rune test with 1 folded thread: the count drawn, the empty text absent; with none, the empty text drawn. |
| 16 | Owed presses (gate1, gate2, signoff, steps) behind another ticket stay cards. | Node test: each of four owed kinds behind the queued ticket is in `cards`, none in `folded`. |
| 17 | Rune's tab counts count cards and fold, equal to the HTML strip's. | Node test: Overview and the repo tab count 2 for 1 card + 1 folded. |
| 18 | The view-queue parity test holds a folded thread; the thread arrows walk cards then fold (holds today, `threadWalk`, pinned). | `view-queue.test.mjs` green with a folded fixture, red against today's view; 1 arrow assert. |

## 3. Findings

- Receipts: `deck/view/thread.mjs:157` and `deck/view/chat.mjs:33` map messages to `{by, at, text}`; the HTML deck's
  `renderSeenBy` (`deck/ui/render-parts.mjs:122`) reads `deliveredAt`/`deliveredTo` through `OWNER_KINDS`
  (`deck/items.mjs:375`). Rune's `Message` (`regions/thread.rs:58`, `regions/chat.rs:42`) has no field for it.
- Times: `hhmm` (`regions/queue.rs:113`) slices chars 11..16 of the UTC stamp, used by `queue.rs:158`, `:324`,
  `thread.rs:277`, `:452`; `chat.rs:147` draws the raw ISO stamp. The window wakes every 30 s (`usage.rs:55`).
- Keys: `app::key` (`app.rs:116`) routes zoom (`Key::Command`, read from a focused field too, `app.rs:210`), Alt
  arrows, then `thread::key`, which bails when anything is focused (`thread.rs:184`).
- Head: the thread head is the first child of `thread::draw`'s page inside the one centre viewport
  (`app.rs:539-550`); the archive's band already sits above that viewport (`app.rs:493-499`).
- Recommended: `deck/view/queue.mjs:22` `cardOptions` keeps `label`/`confirm` and drops `reply.mjs`'s
  `recommended`; the thread's options mark it (`reply.rs:612`). A `recommended` outside the options is refused at
  post (`deck/store-core.mjs:520`), so the "no exact match" theory is dead: "sometimes" is thread page yes, card no.
- Composers: `reply.rs:748` Enter inserts "\n"; `chat.rs:172` Enter sends. Rune's `on_input_key` runs before the
  editor (`rune/src/el/input.rs:215`); table cells already use it (`reply.rs:803`).
- Fold: `queueView` (`deck/view/queue.mjs:78`) uses `shownOf` only; HTML home folds with `foldedOf`
  (`render-pages.mjs:277`, words inline at `:182`); `threadWalk` (`render-pages.mjs:407`) already walks the fold.
  Tabs count `shown` only (`deck/view/tabs.mjs:16`). `queue.rs:365` draws the empty text on no cards.
- HTML deck: has receipts, the card mark and the fold already; its chat is a plain textarea (Enter = new line).

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| `seenOf` (deck/view/thread.mjs) | `seenOf(message) -> { by: string[], at } \| undefined` | the receipt rule both views share | in-process, pure |
| `thread::seen_line` (Rune) | `seen_line(seen: &Seen, dark) -> El` | the receipt words for thread and chat | in-process |
| `queue::since` (Rune) | `since(iso: Option<&str>, now: SystemTime) -> String` | every drawn time; `hhmm` deleted | in-process, pure |
| `thread::head` / `thread::key` (Rune) | `head(v, cx) -> El`; `key(s, ev, tx) -> bool` | the head out of the viewport; Ctrl+, / Ctrl+. | in-process |
| `reply::sends` (Rune) | `sends(ev: &KeyEvent) -> bool`; `SEND_HINT` | Ctrl+Enter for both composers | in-process, pure |
| `queueView` (deck/view/queue.mjs) | `queueView(reads, query) -> { cards, folded, foldSummary, stateLines, ended? }` | the fold beside the cards | in-process, pure |

Deletion test: `hhmm` dies (folded into `since`); `renderSeenBy` keeps its own two-line filter (HTML deck out of
scope, the duplication is 2 lines). No fold slice: each seam is new or changed inside its own slice.

## 4. Ubiquitous language

- **Receipt**: the "Seen by" line under a user message, from `deliveredTo`/`deliveredAt`.
- **T+ time**: elapsed since a stamp, "T+4m", "T+2h5m", "T+3d4h"; the stamp itself on hover.
- **Thread head**: the row with back, state, ‹ code ›, X/N.
- **Send key**: Ctrl+Enter in a composer.
- **Fold**: threads waiting behind another ticket, as ADR 0204 names it.

No new lasting term for `GLOSSARY.md`.

## 5. Locked decisions

- **L1** Depth: forks (user, `itm_928c4f393053`).
- **L2** Rune only. The HTML deck already has receipts, the card mark and the fold. Rejected: touching both, no gap.
- **L3** The view carries raw data (`seen.by` kinds, `seen.at` stamp); Rune words and times it. Rejected: a
  server-rendered "Seen by …" string, which fixes the time server-side against T+; Rune reading the store directly.
- **L4** T+ is computed in Rune at draw from the system clock, since the message was sent (user, A2), for every
  Rune time; hover keeps the stamp. Rejected: run start, which the overview has no single one of.
- **L5** The thread head is drawn above the centre viewport, as the archive band is. Rejected: a sticky child in the
  viewport, which Rune's scroll does not offer.
- **L6** Ctrl+Enter is the one send key in both composers; Enter makes a new line in both (user, A1).
- **L7** The fold's summary words come from one export of `render-pages.mjs`, used by the HTML home and the view.
  Rejected: typing them again in Rust. Tabs count the whole queue as the HTML strip does.
- **L8** QA: the Rune app built from the feature worktree, pointed (`PILOT_DECK_PORT`, `PILOT_DECK_DIR`) at a
  scratch deck seeded from `pilot store export`; the user looks at that window; the live deck and the installed
  Rune are not touched (user, `itm_bc88248d066c`).

## 6. Assumed decisions

- **A1** Chat card plain Enter makes a new line. Posted `itm_5a6fa253ecac`. User answer: "Enter makes a new line".
  Verdict: stands — answered Enter makes a new line on itm_5a6fa253ecac, inside the timer's 20 min
- **A2** T+ since sent, every Rune time. Posted `itm_66032606a57d`. User answer: "Since it was sent".
  Verdict: stands — answered Since it was sent on itm_66032606a57d
- **A3** No Ctrl+Enter on the HTML deck. Trades: the two decks differ on the send key. Rejected: HTML parity, not
  asked. Not posted (depth forks: same deliverable either way for the Rune ask).
  Verdict: stands — assumed: Rune only, itm_c722c97a2bcf open
- **A4** Ctrl+, / Ctrl+. fire with the reply box focused, as zoom keys do. Trades: a field never gets those chords.
  Rejected: only with nothing focused, which fails the moment the user is replying. Not posted (forks).
  Verdict: stands — no queued ticket binds Ctrl+, or Ctrl+. in Rune
- **A5** Ctrl+Enter in a table cell sends too. Trades: none seen. Rejected: cells only step.
  Verdict: stands — one send key everywhere in the reply box is what the user asked for
- red team: S4 moving the head out of `thread::draw` breaks `Fit::of`'s `layout_with("thread-head")` if the key
  moves; S4 keeps the key on the head row.
- red team: `thread::key` returns at `tx.focused()` (`thread.rs:184`), so Ctrl+, from the reply box would be lost;
  S4's check runs before it (A4).
- red team: S5's Ctrl+Enter must take the Reply button's path, echo `after` included (`reply.rs:657-666`), or the
  echo draws twice; S5 makes one `send_now` both call.
- red team: the state line's time column is `time_ch` wide (`theme.rs:547`); "T+2h5m" is 6 chars to "HH:MM"'s 5.
  S6 owns the width.
- red team: S2 and S3 both edit `deck/view/queue.mjs` and `queue.rs`; S3 comes after S2. S6 edits every time site
  and so comes last.
- red team: tests pinning today's tab counts or "Nothing is waiting on you." break under S2; S2 owns
  `deck/rune/tests/deck/empty.rs` and `deck/test/view-queue.test.mjs`.

## 7. Out of scope

The HTML deck (L2, A3); local-time clocks; editing stored delivery records; receipts on agent messages; other key
bindings; the thread-transfer and hand-off tickets left in the red queue.

## 8. Slices

Width 3; longest stem 3

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | A delivered reply shows "Seen by" in Rune | 1, 2, 3, 4, 5 | `deck/view/thread.mjs`, `deck/view/chat.mjs`, `deck/test/view-thread.test.mjs`, `deck/test/view-chat.test.mjs`, `deck/rune/src/regions/thread.rs`, `deck/rune/src/regions/chat.rs`, `deck/rune/tests/deck/thread.rs`, `deck/rune/tests/deck/chat.rs`, `docs/adr/NNNN-rune-read-receipts.md` (new) | – | rust | [S1](slices/S1.md) |
| S2 | Rune home draws the fold of threads behind other tickets | 14, 15, 16, 17, 18 | `deck/view/queue.mjs`, `deck/view/tabs.mjs`, `deck/ui/render-pages.mjs`, `deck/test/view-queue.test.mjs`, `deck/rune/src/regions/queue.rs`, `deck/rune/tests/deck/queue.rs`, `deck/rune/tests/deck/empty.rs` | – | typescript | [S2](slices/S2.md) |
| S3 | A home card marks its recommended option | 10 | `deck/view/queue.mjs`, `deck/test/view-queue.test.mjs`, `deck/rune/src/regions/queue.rs`, `deck/rune/tests/deck/queue.rs` | S2 (`queue.mjs`, `queue.rs`) | rust | [S3](slices/S3.md) |
| S4 | The thread head stays put and Ctrl+, Ctrl+. walk it | 7, 8, 9 | `deck/rune/src/app.rs`, `deck/rune/src/regions/thread.rs`, `deck/rune/tests/deck/nav.rs`, `deck/rune/tests/deck/scroll.rs`, `deck/rune/tests/deck/centre.rs` | S1 (`thread.rs`) | rust | [S4](slices/S4.md) |
| S5 | Ctrl+Enter sends from the reply box and the chat | 11, 12, 13 | `deck/rune/src/regions/reply.rs`, `deck/rune/src/regions/chat.rs`, `deck/rune/tests/deck/reply.rs`, `deck/rune/tests/deck/chat.rs` | S1 (`chat.rs`, `tests/deck/chat.rs`) | rust, security | [S5](slices/S5.md) |
| S6 | Every Rune time reads T+ | 6 | `deck/rune/src/regions/queue.rs`, `deck/rune/src/regions/thread.rs`, `deck/rune/src/regions/chat.rs`, `deck/rune/src/theme.rs`, `deck/rune/tests/deck/thread.rs` | S3 (`queue.rs`), S4 (`thread.rs`), S5 (`chat.rs`) | rust | [S6](slices/S6.md) |

S1 is the walking skeleton: store field → view → Rune draw → a window, the receipt end to end.

## 9. Acceptance evidence

In the QA build of Rune on a scratch deck seeded from `pilot store export` (L8):

1. Home: a question card reads "(recommended)" on one option (10); the fold under the cards reads "1 waiting on
   other tickets" and opens to its card; the tab counts match the HTML strip (14-17).
2. Every time reads T+, the stamp on hover (6).
3. Open a thread: a delivered reply reads "Seen by pilot · T+…" (3, 5); scroll to the end, the head stays (9);
   Ctrl+. and Ctrl+, walk the arrows, nothing at an end (7, 8, 18).
4. Type in the reply box: Enter breaks a line, Ctrl+Enter sends; hover Reply reads Ctrl+Enter (11, 13).
5. Chat card: receipt under a delivered message (4, 5); Enter breaks a line, Ctrl+Enter sends; hover Send (12, 13).

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | `slice/rune-read-receipts-s1` | – | – | – | 1-5 |
| S2 | planned | `slice/rune-read-receipts-s2` | – | – | – | 14-18 |
| S3 | planned | `slice/rune-read-receipts-s3` | – | – | S2 | 10 |
| S4 | planned | `slice/rune-read-receipts-s4` | – | – | S1 | 7, 8, 9 |
| S5 | planned | `slice/rune-read-receipts-s5` | – | – | S1 | 11, 12, 13 |
| S6 | planned | `slice/rune-read-receipts-s6` | – | – | S3, S4, S5 | 6 |
| rune-read-receipts | planned | `feat/rune-read-receipts` | – | – | S1-S6 | 1-18 |
