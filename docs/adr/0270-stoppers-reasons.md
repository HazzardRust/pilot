---
status: accepted
date: 2026-12-05
tags: [deck, stoppers, ledger]
supersedes: []
superseded_by: []
paths: [docs/design/stoppers-reasons/architecture.md, deck/stoppers.mjs, deck/stopper-kinds.mjs, deck/stopper-logs.mjs]
---
# `pilot stoppers` prints a reason line of fixed codes under a kind

`pilot stoppers` prints, under a kind's line, `C7 reasons <code> <n>, …`: every reason among the window's events with its count, most common first and ties by name, so the counts sum to the kind's count and the top cause comes first (stoppers-reasons L2). This amends ADR 0253 L5, which allowed only numbers and fixed labels on a line: a reason code is a fixed label too, a short lower-case literal the kind's own code returns, never text taken from a log line or an item. C7's codes are `deck timeout`, `deck refused` and `deck error`, the codes of handoff-trace's `heldFor`, plus `deck starting`, a refusal at most 5000 ms (inclusive) before a `deck started` trace row, and `unrecorded`, a refusal stamped before the trace's first row or with no trace, where no deck start can be checked (L3, L5). The classification runs by regex inside `deck/stopper-logs.mjs`, and the line never leaves that module. A kind with no event in the window, or whose log is missing, prints no reason line. Rejected: printing the top reason only (hides the second cause, 12 against 11 on the live logs); matching a deck start on either side of the refusal (calls a refusal to a deck that just restarted "starting"); printing the matched line or any substring of it (ADR 0253's no-log-text rule).
