# steps-done-prune: Human steps: Done on the card, and the branch prune runs itself

Ticket `itm_ccff2a87bd94` · design branch `design/steps-done-prune` from `origin/hazzardrust-pilot` 67bcc807 · ADR 0233 (`docs/adr/0233-steps-done-prune.md`)

## Overview

- **What changes**: every Human steps card on the deck's home page gets its own Done button, in the browser deck and the desktop window.
- **Why**: closing a steps thread meant opening it first, and the user has seven of them open.
- **What you'll notice**: one press on a card closes that thread and its ticket, and the card leaves the queue.
- **Can it be undone**: two-way door; a revert removes the button, and only the deck's home cards change.

## 1. Problem

"can you add the 'done' button to the preview cards of the "human steps" threads?" A steps thread's Done is on its
page only, so each of the 7 open threads costs an open and a press. And "each of the human steps have that one
command ... it is not really a human step if it is that repetitive": every thread ends "Prune other runs' branches:
pilot branches prune --dry-run first."

## 2. Spec

Line 1 relayed to the user through main (2026-11-29). Draft line 3 dropped (F3). Draft line 2 split: the step's
removal is already on the base (F1); the sweep that would replace it waits on the user (A1, §7).

| # | Behaviour | Evidence | Bar |
| --- | --- | --- | --- |
| 1 | An open steps thread's home card carries Done, in the HTML deck and the Rune window; one press closes the thread and its ticket as the thread page's Done does, with no confirm and without opening it. | A view test and a Rune region test on a scratch deck with 2 open steps threads and 1 question; the user's look at both decks. | 1 Done on each of the 2 steps cards, 0 on the question and on a closed steps card; after one press: that thread `resolved`, its ticket `closed`, 1 steps card left. |
| 2 | No steps thread a landing posts carries a branch-prune step. *Already true on the base (F1)*; kept as a pin. | `deck/test/human-steps-fill.test.mjs:67`, unchanged and green. | 0 steps matching `branches prune`. |

practitioner: a deck/inbox designer — the card's Done sits where the eye already is, in the card's action row, and
the page lands back where it was pressed (`back`), as the user-thread card Close does (deck-polish L9).
practitioner: raw material is the live store, `~/.claude/pilot/deck.json`: 25 steps threads, 7 open, every one since
11-27 ending in the prune step.

## 3. Findings

- **F1** The prune step left `stepsOf` on 2026-11-25 (`14b7eb8b`, prune-worktrees S3; on main at `e13f2364`), pinned by
  `deck/test/human-steps-fill.test.mjs:67`. The running deck is the installed cache, still `PRUNE_STEP` at
  `~/.claude/plugins/cache/pilot/pilot/0.9.11/deck/closing-report.mjs:135`; both read version 0.9.11. Nothing this run
  lands shows until the installed plugin is refreshed.
- **F2** The step's removal automated nothing: a landing deletes only its own run's merged branches
  (`scripts/land.mjs:183` `deleteRunBranches`, `runOwns`), and ADR 0228 L10 keeps other runs' leftovers a by-hand
  sweep. Probe over origin today: 75 known runs, 73 landed, 26 leftover branches merged, 3 unmerged, 2 unowned.
- **F3** `stepsOf` always puts the main-merge step first (`deck/closing-report.mjs:119`) and `postSteps` refuses 0
  steps (`deck/store-steps.mjs:49`), so a steps thread with no step left cannot occur.
- **F4** The thread page's Done is `renderStepsDone` (`deck/ui/render-cards.mjs:56`), a plain post to `/close`;
  `/close` (`deck/server-routes.mjs:503`) runs `closeItem` → `doneOn` (`deck/store-items.mjs:753`), closing the thread
  and its ticket in one write, and redirects to `back` when sent. No server change is needed.
- **F5** The HTML card is `renderCard` (`deck/ui/render-cards.mjs:332`); its only close today is `renderCardClose`
  (`deck/ui/render-parts.mjs:551`), user threads only, behind a confirm.
- **F6** Rune draws `cardOf` (`deck/view/queue.mjs:31`); `closable` is sent but `regions/queue.rs` never reads it.
  Rune's thread Done already posts `Action::Close` (`deck/rune/src/regions/thread.rs:82`).

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Card Done (`deck/ui/render-cards.mjs`) | `renderCardDone(item, back) -> html` | the card's Done form; `''` for any but an open steps thread | in-process |
| Card view (`deck/view/queue.mjs`) | `cardOf(...) -> Card & { done: boolean }` | `done` read as `renderCardDone(item, back) !== ''`, as `closable` reads `renderCardClose` | in-process |
| Rune card (`deck/rune/src/regions/queue.rs`) | `Card.done`; a `card-<id>-done` press → `Action::Close { id }` | the press, once, in flight under `SENT<id>` | local-substitutable (scratch deck) |
| Close (`deck/store-items.mjs`) | `closeItem(id)` → `doneOn` | unchanged, reused | in-process |

Deletion test: `renderCardDone` deleted, its markup reappears in `renderCard` and `cardOf` needs its own predicate,
so it stays. `closeItem` already holds the steps close; nothing is folded. No fold slice.

## 4. Ubiquitous language

- **Steps thread**: an item of kind `steps`, posted by `postSteps`, closed only by the user's Done.
- **Card**: a queued thread drawn on home, in either deck.
- **Card Done**: the Done button on an open steps thread's card; the thread page's Done is **page Done**.
- **Sweep**: deleting other landed runs' merged branches during a landing (conditional, §7).

## 5. Locked decisions

- **L1** Both decks, from one predicate: the HTML card renders `renderCardDone`, and `cardOf` derives `done` from
  it. Rationale: steps-in-previews L1, one fix reaches both decks. Rejected: HTML only (Rune users keep the open-first cost).
- **L2** Card Done posts at once, no confirm, as page Done does (steps-in-previews L6; the undo is none, as on the page).
  Rejected: the user-thread Close's confirm (a steps thread hands the pilot no default to read first).
- **L3** No server, store or route change: `/close` already closes a steps thread and its ticket (F4).
- **L4** Stored threads are not rewritten: the 7 open ones keep their stale prune step and are closed by Card Done.
  Rejected: stripping the step from `deck.json` (a data rewrite for text the user is about to close).
- **L5** Draft line 3 is dropped (F3); no slice pins an impossible case.
- **L6** This run's ADR is `docs/adr/0233-steps-done-prune.md` (ADR 0233), numbered at landing; it amends ADR 0216's
  out-of-scope line "A Done on the home card".

## 6. Assumed decisions

- **A1** *assumed* — Spec scope (main's question `itm_781ba4c38d73`): default "Card Done only"; ADR 0228 L10 stands and
  no landing sweeps other runs' branches. Trades: 26 merged leftovers stay on origin until swept by hand. Rejected:
  "Also build the sweep" (§7), which overrides L10.
  User, 2026-11-29: "Card Done only".
  Verdict: stands — user chose Card Done only
- **A2** *assumed* — Grilling depth (main's question `itm_1ebaa452d8ff`): the user pressed "No grilling"; a pushback
  is out. Default taken: forks only, so the sweep's reach is posted only if A1 opens it.
  User, 2026-11-29: "No grilling", then after one pushback "no grilling". Overridden: the architect alone would pick
  the prune's reach; moot under A1, no reach fork posted.
  Verdict: stands — user chose No grilling

## 7. Out of scope

- The sweep, unless A1 is answered "Also build the sweep". Then it adds, as notes.md sketches: spec 3, a landing
  deletes the merged branches every landed run owns on origin and the run remote and prints each; spec 4, a live
  run's branch is never taken; spec 5, a failed sweep is a line, never a failed landing; and slices for them.
- Refreshing the installed plugin (F1): a release step, not this run's.
- Deduping "Merge #167" across open threads: the merge step stays the user's.
- The thread page, the reply box, `/close` itself.

## 8. Slices

Width 1; longest stem 2

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | A steps card in the HTML deck closes with Done | 1, 2 | `deck/ui/render-cards.mjs`, `deck/test/steps-card-done.test.mjs` (new), `docs/adr/0233-steps-done-prune.md` (new), `docs/adr/0216-steps-in-previews.md`, `docs/adr/README.md` | – | `pilot:typescript-reviewer` | [S1](slices/S1.md) |
| S2 | A steps card in the Rune window closes with Done | 1 | `deck/view/queue.mjs`, `deck/test/view-steps.test.mjs`, `deck/rune/src/regions/queue.rs`, `deck/rune/tests/deck/queue.rs` | S1 (`renderCardDone`) | `pilot:rust-reviewer` | [S2](slices/S2.md) |

S1 is the walking skeleton: card markup → `/close` → `doneOn` → the home page without the card, in the deck the user opens.
red team: S1's press test must post through the real `/close` with `back`, since `renderCardClose`'s user-only guard
(`render-parts.mjs:551`) shows a card form can exist while the route refuses its kind; checked, `CLOSABLE_KINDS`
holds `steps` (`deck/items.mjs:530`). red team: S2 reading `closable` instead of a new `done` would give user threads
a no-confirm Close in Rune; S2 adds `done` and leaves `closable` alone. red team: Rune's `press` posts `/reply` with a
choice, refused on a record (ADR 0148); S2's Done posts `Action::Close`, not `press`. red team: spec 2's pin lives in a
file neither slice owns; S1 runs it in its verification, so it is delivered by evidence, not an edit.

## 9. Acceptance evidence

1. Scratch deck (QA's worktree, spare port) with 2 landed green tickets, each with an open steps thread, and 1 question:
   the HTML home shows Done on the 2 steps cards and not on the question.
2. Press Done on one card: the page stays on home, that card is gone, its ticket reads `closed`; 1 steps card left.
3. The Rune window on the same deck: Done on the remaining steps card; press it: the card is gone, the ticket closed.
4. A landing on the scratch deck posts a steps thread with no `branches prune` step.

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | slice/steps-done-prune-s1 | – | – | – | 1, 2 |
| S2 | planned | slice/steps-done-prune-s2 | – | – | S1 | 1 |
| feature | planned | feat/steps-done-prune | – | – | S1, S2 | 1, 2 |
