# blocking-bar design notes

- Merge: none (itm_3e7b09ae9c39). No red ticket shared the surface. itm_5c42187e60a7 (`pilot stoppers`) is only §9's measuring tool.
- Grilling depth: `every` (itm_85bb8c8bb4a6).
- Spec answers, all four the default: A1 Skip only, A2 Claim with class, A3 After landing, A4 Refuse.
- QA environment (proposed): a scratch deck, with a temp `PILOT_DECK_DIR` and its own port (never 4321), its daemon run from the `feat/blocking-bar` worktree. Items are posted through the HTTP tool route with backdated `postedAt` for the 20-min cases, and the gate2 card is opened in a browser at that port. No credential is needed.
- Why the bar check is author-gated: `postItem` already gates `questionShapeGaps` on a stamped author (`deck/question-shape.mjs:29`). Three posters are unstamped: the hook's `Blocked:` item, the deck's conflict question, and tests. Each is covered in L2.
- The analyst's lat.mjs and exp-c1 scripts are not in the repository. The minutes measure stands on itm_5c42187e60a7 landing.
