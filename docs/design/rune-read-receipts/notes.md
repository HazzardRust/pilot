# Design notes: rune-read-receipts

- Base re-cut from `feat/handoff-trace` (what `pilot base` printed, parked red with no Gate 2) to
  `origin/hazzardrust-pilot` d4e27341 on the pilot's word; nothing was committed before the re-cut.
- Merged `itm_1a1c91c67f39` (Rune home fold) on the user's "Merge these" (`itm_17d0ece80def`): same files
  (`deck/view/queue.mjs`, `regions/queue.rs`) as spec 6 and 10.
- Spec renumbered: the ticket's comments reused 6-8 twice. Composer lines are 11-13; the merged ticket's 1, 2, 3, 4,
  6 are 14-18; its 5 holds today (`threadWalk`, `render-pages.mjs:407`) and is pinned in 18.
- "Sometimes" on line 10: `store-core.mjs:520` refuses a `recommended` outside the options, so the card simply never
  carried it (`view/queue.mjs:22`). One probe; no store read needed.
- Ctrl on Windows: zoom's Ctrl+= arrives as `Key::Command('=')` (`app.rs:217`); whether Ctrl+Enter sets `mods.ctrl`
  or `mods.cmd` was not settled from rune's source; S4 and S5 read one real event first and accept either.
- Window wakes every 30 s (`usage.rs:55`), which keeps T+ fresh without a new timer.
