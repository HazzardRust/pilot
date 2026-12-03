---
status: proposed
date: 2026-12-03
tags: [rune, deck, release, ci]
supersedes: []
superseded_by: []
paths: [scripts/rune-pin.mjs, .github/workflows/gate.yml, deck/rune/, deck/DESIGN.md, docs/design/rune-polish/architecture.md]
---
# Rune polish: zoom, an icon, a speed log, one deck's arrows, a menu for the column, and a version that reaches main only with its pin

We decided to fix the rough edges the user hit in one sitting with Rune, and to stop a plugin version reaching `main` without its own Rune pin, which is how the installed 0.9.13 came to carry a 0.9.12 pin and the user came to run a hand build. The design is `docs/design/rune-polish/architecture.md`.

## Context

The user reported, in ticket itm_3dddd587846b: no Ctrl+scroll zoom, a blank taskbar icon, a deck that feels slow with nothing measuring it, a Table button and focus rings clipped at the viewport's edge, a long thread title running under the `‹ D3 ›` selector, thread arrows that walk out of the open deck, a right column that takes too much room, tabs that do not read as tabs, Enter that does nothing on a focused control, and inline thread titles that look like plain text. Their Rune was a hand build because release 0.9.13 shipped its plugin version with the previous version's pin: nothing checked that the two agreed on the way to `main`.

## Decision

- **L1** Zoom is Rune's `cx.zoom`, never a scale of our own tokens.
- **L2** The speed row is written by Rune, the only process that sees a press and the view it caused; store bytes and items come from `/api/health`.
- **L3** `threadWalk` takes the deck filter, so Rune and the HTML page walk alike.
- **L4** The pill rule lives in `theme.rs` beside `control` and in `deck/DESIGN.md` §3; the centre viewport insets all sides by `RING_ROOM`.
- **L5** The menu reuses `strip::draw`'s controls in an anchored popover; no control's post changes.
- **L6** Enter on a focused control gets no code: it is on the base (ADR 0236 L2) and reaches the user through the pin check and QA's build.
- **L7** The pin check, `node scripts/rune-pin.mjs check`, runs only on pull requests into `main` (`github.base_ref == 'main'`), and refuses a `plugin.json` version whose `deck/rune/release.json` is not its own `v<version>` pin.
- **L8** Grilling went to forks only: decisions whose paths look visibly different reached the user (A3, A4, A5); the rest stood assumed to Gate 1.
- **A1** The icon is `deck/ui/favicon.svg`'s two cards as a 256 px PNG set by `rune::set_app_icon`.
- **A2** Zoom is one level for the window, remembered in `rune-deck.json`.
- **A3** ⋯ sits at the top right, on the same line as the deck tabs (the user's answer, itm_d7d0269cfa30).
- **A4** An inline thread title is a link: link ink, opening the thread (the user's answer, itm_c45c8d6e2c12).
- **A5** The speed log is always on, rotated to `rune-speed.1.jsonl` past 1 MB (the user's answer, itm_f5df0a29a4a9).
- **A6** Weekly alerts and Start/Resume/Close go into the menu with Open/All and Create.
- **A7** The items screen stays, reached by `--open screen=items`; only its button goes.
- **A8** The pin is a gate check, not a fix of the installed 0.9.13: an install at the same version does not refresh, so the user sees the new Rune from 0.9.14 or from a build of the feature tip.
- **A9** A pinned taskbar shortcut with Rune closed keeps the generic icon.
- **A10** Reply drafts live in memory for the session, at most 20 threads, the least recently touched dropped first; never written to disk.
- **A11** A closed thread shows its kept draft under Reopen, read-only, and Reopen puts it back in the box.

## Considered and rejected

- Multiplying `theme.json` sizes for zoom (L1): every region would be re-laid by hand.
- The daemon logging POSTs for speed (L2): it cannot see a press turn into a view. Rune reading `deck.json` (ADR 0206 L1).
- Filtering in `threadView` only (L3): the HTML page would walk differently.
- Per-button margins for the pill rule (L4): 54 press sites, ADR 0236's rejected `on_key` per control.
- A native OS menu (L5): Create's name field cannot live in one.
- The pin check in `npm test` on every branch (L7): every branch cut between a version bump and its pin would go red for the ~8 minutes the release build takes.
- Fetching the pin from the network to repair 0.9.13 in place (A8): ADR 0224 L1 forbids a network pin.
- A purpose-drawn icon (A1), per-screen or unremembered zoom (A2), the menu at the tab row's right end under `tabs.rs` (A3, before the user moved it there), bold or italic titles (A4: italic already marks evidence lines), an opt-in `RUNE_SPEED=1` (A5: the slowness would go unrecorded), a narrower column (A6), deleting the items screen (A7), a `winres` build dependency for the exe icon (A9), and drafts in `rune-deck.json` (A10: message text on disk, which prefs forbid).

## Consequences

- A release PR into `main` whose version has no matching pin fails the Gate workflow, naming both versions; the release run's pin commit must land first. Branches other than `main` never run the check.
- What the check cannot see: whether GitHub sets `base_ref` as expected on a real PR into `main`; the next release PR's own run shows it.
