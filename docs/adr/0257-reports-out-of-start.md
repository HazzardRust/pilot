---
status: accepted
date: 2026-12-06
tags: [deck, read, reports, session-start]
supersedes: []
superseded_by: []
paths: [docs/design/reports-out-of-start/architecture.md, deck/read.mjs, deck/closing-report.mjs, deck/store-items.mjs, deck/server-tools.mjs]
---
# The deck keeps closing reports and ticket bodies out of a pilot's start

A fresh pilot session put 25-55k chars of deck reads into its first turn: open closing reports nobody closed, an open read widened to `limit: 100`, and whole ticket bodies on a windowed by-id read. We decided four things, all in the deck, so every reader gets them and no prompt has to enforce them.

The pilot's `Findings:` reply on an open report closes it in the same write (L2), silently, as a report's close always is: `findingsOn` in `deck/closing-report.mjs` appends and closes, and `addPilotMessage` calls it (L5, because `deck/store-items.mjs` sits at its 800-line bar). A second reply on the closed report is refused like any closed thread's. Rejected: a daemon sweep that closes answered reports later, which leaves a window open.

An open read keeps at most the newest 3 reports (`REPORT_CAP` in `selectItems`, L3), so `deck_read`, `/api/items` and the hand-off hook select alike; a read of every item keeps every report. Rejected: a cap in the hook or a prompt line alone; the hook is one of four readers. Reports already open need no migration (A3): the cap hides the rest.

The pilot's open read is clamped to 20 and the answer says `capped: {asked, limit}`, in both the brief and the full answer (L4). Other readers keep the 1-100 range. Rejected: refusing the pilot's `limit`, which costs a turn and a retry.

A by-id read with a positive `messages` window that keeps the post clips a ticket's body to 1200 chars and marks `bodyClipped: <full length>` (A1); `'all'` and a negative window return it whole, and no other kind is clipped (L6): gate, question and walkthrough bodies are walked whole.

**Consequences**: a pilot needing a whole ticket asks `messages: 'all'`. A report past the newest 3 is still on the Reports tab and in a read of every item, never in an open read.
