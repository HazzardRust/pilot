# press-read-once notes

These figures are copied from the problem analysis logbook (itm_555378e07468, 2026-12-02), which lived in a scratchpad that may be cleared.

## Main-thread readDeck by caller, 4 clients, 10 presses (prof1, base)

| Caller | ms |
| --- | --- |
| listItems < route | 1831 |
| listAdded < route | 1772 |
| listDeckNumbers < route | 1751 |
| listStoredRuns < route | 927 |
| listStoredRuns < listRuns < route | 889 |
| listItems < seeThread < route | 824 |
| listItems < settleCrew < armHandoffs < announceChange | 792 |
| deckSnapshot < armHandoffs | 780 |
| addReply < route (writer) | 767 |
| total | 10331, so ~12 parses per press at ~86 ms |

## H1 confirm (ab.sh, fresh scratch deck each run)

Columns: Rune thread view fetch / press-to-done, page `/`, page thread, health max (ms).

| Mode | Rune thread | page / | page thread | health max |
| --- | --- | --- | --- | --- |
| off | 452/689 | 245/462 | 451/688 | 380 |
| stat | 144/252 | 67/179 | 119/227 | 137 |
| pass | 212/363 | 114/258 | 211/362 | 149 |
| off | 437/622 | 241/426 | 435/621 | 354 |
| stat | 258/414 | 100/265 | 212/375 | 160 |
| pass | 242/400 | 115/274 | 240/399 | 203 |

In the stat probe, writers shared the frozen deck and hit "500 Cannot assign to read only property 'seq'" at store-items.mjs:333. That is why L1 gives the snapshot to readers only.

## Notices

At the live pace, 30 of 34 notices carried no store write. 50 % of Rune home refreshes and 68 % of home-page refreshes returned identical content, about 693 ms each on the page.

## Brief source

The commit trailer, PR footer and flaky tests are copied from `docs/design/fundamentalist-extensibility/brief.md` on the base, as the pilot directed.
