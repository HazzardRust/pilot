# statusline-token-count design notes

- 2026-12-07: `pilot base` printed `feat/handoff-trace` cdd453aa, which lacks #221 (7c05110c). The first cut merged `origin/hazzardrust-pilot` into it (f7f44fe4). Its gate read 6066 pass, 1 fail: `glossary.test.mjs:63` pins 115 terms against 119, handoff-trace's red. The deck refused the gate1 for want of a green run.
- Re-cut: `design/statusline-token-count` is cut afresh from `origin/hazzardrust-pilot` (60573486), carrying only `docs/design/statusline-token-count/` (A1, the default of itm_f26ee4cb6a63, unanswered). The remote `design/` and `feat/statusline-token-count` at f7f44fe4 are the first cut. Replacing them needs a force-push, which the pilot takes to the user.
- Depth: no grilling (itm_76ff1c1ac48b). Every decision is assumed and goes to the verdict pass.
- Merge thread itm_8bc35f0b9bbd: merged none.
