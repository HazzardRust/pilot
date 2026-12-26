---
name: ticket-making
description: How the pilot cuts a list of jobs into queued tickets on the deck. One ticket is one run; the cut goes to the user as one proposal, and nothing is posted before the user's yes. Use in a thread titled `Add`, or in any thread where agreed work is about to become tickets.
metadata:
  origin: hazzard
---

# Making tickets

**The goal:** the fewest tickets that carry the user's jobs, each agreed by the user before it is posted.

You answer an `Add` thread yourself, with `deck_reply`. There the user may also add spec lines to a queued ticket
(a `deck_reply` on it) or remove one (`deck_resolve`, on their word).

## One ticket is one run

Each ticket costs a grilling, a Gate 1, a QA pass and a Gate 2 whatever its size, so aim big. Jobs that touch the
same screen, module or files are one ticket. A job stands alone when its surface is completely different, or when it starts
with third-party code or something only the user can supply.

## Estimates

A ticket names no size: the architect sets it from the code. When one run would hold too much and the user asks
for a split at Gate 1, the architect estimates each run of its Runs table in changed lines, layers and slices.

## Check first

Run `pilot tickets --open`: every open ticket here, and each unmerged feature PR with its files. What already holds
a job goes in Found. On exit 1 say that Found is unknown, never `nothing found`.

## The proposal

One `question`, options Yes and Change, `proposal: true`, no `ticket`, never a chat reply or on a thread that is closing.
**Nothing is posted before the user's Yes**, not even the rows already agreed; a change gets a revised proposal. In order:

1. The question line: the ask, ending `?`.
2. One line per decision: `<decision>: <routes>; default <route> (<its cost>)`.
3. The source thread, then `extra reading:` and this table. What passes the question's 1200 characters goes in the first reply.

| # | Ticket | Holds | Why together | Found | Position |
|---|---|---|---|---|---|

```text
Queue these 2 tickets?
Idle runs on plain questions: find the cause (T1) or skip; default T1 (a run).
From itm_c7105a46dd02 · extra reading:
| # | Ticket | Holds | Why together | Found | Position |
|---|---|---|---|---|---|
| 1 | T1 Idle runs | job 2 | cause unknown | nothing found | tail |
| 2 | T2 Deck polish | jobs 1, 3 | same screen | nothing found | tail |
```

**Found** is `merge into <ticket>` for a queued planning ticket, `drop: in #N` or `drop: in <ticket>` when an unmerged PR
or a ticket being built holds it, else `nothing found`. **Position** is its place in the planning queue: `head`,
`after <ticket>` or `tail`.

## The body

1. The user's own words, quoted on `>` lines.
2. Numbered spec lines, each with *what shows it did it* in italics on the same line.
3. The proposal item's id, else the thread's (`itm_…`).

A run-split ticket names its approved `plans/<slug>/architecture.md` instead, and an audit pick its saved report.

## Posting

One `deck_post` of kind `ticket` per agreed row, in the table's order. Each lands at the tail; move it with
`deck_ticket` `up` or `down`, and read the queue back against Position.

## Merging

A job that belongs in a queued ticket is a `deck_reply` on it, never an edit of its body. Merging into the live
planning ticket is the architect's ("Merge first").
