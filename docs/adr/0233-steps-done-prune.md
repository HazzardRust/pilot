---
status: proposed
date: 2026-11-29
tags: [deck, human-steps, card]
supersedes: []
superseded_by: []
paths: [deck/ui/render-cards.mjs, deck/test/steps-card-done.test.mjs]
---
# An open steps card closes with Done, with no confirm and no rewrite of stored threads

We decided that an open steps thread's home card in the HTML deck carries its own Done, a plain post to `/close` with the card's page as `back`, drawn by `renderCardDone` after `renderCardClose`, with no confirm, and that no stored thread is rewritten.

## Context

ADR 0216 queued an open steps thread as a home card in both decks but left Done on the thread page, so the user opened each thread to press it. `/close` already closes a steps thread and its ticket in one write (`doneOn`), and a card's `back` lands the user where they pressed.

## Decision

- `renderCardDone(item, back)` returns the Done form for an open steps thread and `''` for anything else; `renderCard` ends with it.
- No `data-confirm`: Done is the user's statement that the steps are done, and the ticket's close it makes has no Reopen, so a confirm adds a press without protecting anything the thread page's Done does not.
- `/close`, `closeItem`, `doneOn` and `renderCardClose` are unchanged, and stored threads are not edited.

## Rejected

- *Drawing Done through `renderCardClose`*: that is a user thread's confirm-and-close row, with a different contract.
- *A confirm on the card only*: the thread page's Done has none.

## Consequences

One press on the home card closes the thread and its ticket. Amends ADR 0216's out-of-scope line "A Done on the home card".
