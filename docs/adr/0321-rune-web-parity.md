---
status: proposed
date: 2026-12-29
tags: [rune, deck, look, parity]
supersedes: []
superseded_by: []
paths: [deck/rune, deck/view, deck/DESIGN.md]
---
# Rune copies the web deck, and a test finds what it lacks

We decided that the Rune window has the web deck's layout, lettering and functions, that the web deck is the reference
and is not changed for it, and that a test compares what the two draw. What only Rune has stays.

## Context

Rune was styled apart from the web page on purpose (`deck/DESIGN.md` section 6). Nothing compared the two, so functions
went missing unseen, and the user found the result worse than the page it was meant to replace (itm_0a524df47bdb).

## Decision

- **The running web page is the reference**, never a description of it. Each screen is judged as a pair of pictures.
- **The test draws one test deck in both clients** and compares words, presses and routes. A gap kept on purpose is
  listed with its reason, and a listed gap that is gone fails too, so the lists only shrink.
- **This reverses** ADR 0246 A3 and A6 (the menu that held the right edge) and ADR 0217 L4 (a thread opened at its newest
  message).

## Rejected

- Rune's own look with the gaps filled: the user chose the exact copy.
- A hand-kept list of fields: it misses exactly the field nobody remembers to add.

## Consequences

A change to one client needs the same change in the other, or a reason in the list. The test sees only the states its
test deck holds, and not places or spacing, which the pictures show.
