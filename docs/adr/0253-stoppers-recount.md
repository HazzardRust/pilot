---
status: accepted
date: 2026-12-04
tags: [deck, stoppers, ledger, archive]
supersedes: []
superseded_by: []
paths: [docs/design/stoppers-recount/architecture.md, deck/stoppers.mjs, deck/stopper-kinds.mjs, deck/archive.mjs]
---
# `pilot stoppers` is a read-only recount over the store union

The stopper ledger was counted with pasted one-liners over deck.json alone, with no window start; since 2026-12-03 the deck archives resolved items to `deck.archive-YYYY-MM.json`, so those one-liners undercount, and 75 of 137 C1 events fell before the window. We decided that `pilot stoppers --from <iso> --to <iso>` recounts every stopper kind over the store union, `storeItems` (deck.json's items then each month archive's, one per id, the live copy first), and reads nothing else of the deck: never `readDeck`, which upgrades and recovers and so writes, never `listItems` or a store writer, and never `deck.json.bak`, `deck.v3-*.json` or `deck.json.replaced-*`, which would double count (L1, L2). Each kind has one event time, and both `--from` and `--to` filter it; there is no default `--from` (L3). Each kind prints its count, summed minutes, minutes with spans merged per ticket, and last-24h count, as one plain line of numbers and fixed labels, never an item's title, body, reply or a log line (L5, A2). Rejected: a script under `scripts/` (not on `pilot`'s surface); `readDeck` (it writes); summed minutes only (hides the double count of overlapping waits); a Markdown table or `--json` (plain lines grep and diff).

**Consequences**: the recount is repeatable and safe to run on the live store, and later kinds plug into `KINDS` behind the same window and union. A kind whose source file is missing says so on its line rather than reading as zero.
