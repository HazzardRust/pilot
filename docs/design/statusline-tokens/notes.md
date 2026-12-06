# statusline-tokens design notes

- 2026-12-07: `pilot base` printed `feat/handoff-trace` cdd453aa, which lacks #221 (7c05110c). On the pilot's word, `design/statusline-tokens` merged `origin/hazzardrust-pilot` (ae8eb37c). The one conflict was `GLOSSARY-LOG.md`, resolved as the union of both sides' rows in date order (A1).
- The glossary test on the merged tree: 45 of 46 pass. `glossary.test.mjs:63` pins 115 terms against 119 (handoff-trace's 4). This is the base's CI red and is not fixed here.
- Depth: no grilling (itm_76ff1c1ac48b). Every decision is assumed and goes to the verdict pass.
- Merge thread itm_8bc35f0b9bbd: merged none.
