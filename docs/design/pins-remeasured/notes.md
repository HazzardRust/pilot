# pins-remeasured design notes

- 2026-12-06: `pilot base` named `feat/handoff-trace` (cdd453aa); `git merge-base --is-ancestor` shows none of the nine rushed commits on it and all on `origin/hazzardrust-pilot` 60573486. Design branch cut from `origin/hazzardrust-pilot` (A1).
- handoff-trace's glossary red: 119 terms on its tip, pin 115 (adds Reason code, Held row, One-shot read, Slow read).
- Lane worst path counted from `hooks/session-handoff.js` `run`: `whileRefused` 3 s, then `deck_read`, `record`, `runs`, `resolve`, each up to 1.5 s.
- Merge step: no red ticket shares the surface (itm_9d064cb4e319).
- Full-suite runs (2 before/after + 5 drift) are planned into S4, not run at design time.
