# fewest-user-steps: design notes

- Merge: itm_9c783a458fd1 (#269) merged on the user's "Merge these" (itm_7eec705b5c15). Most of #269 is already met on the base by #254 (e43b9d72): url, login, dir and steps in Rune. #269 was filed against installed 0.9.19, which predates that landing. What is left is S7.
- Overlap, checked with `git diff --stat origin/hazzardrust-pilot...origin/<branch>` on 2026-12-14:
  - feat/handoff-rate: `deck/server-tools.mjs` only. No shared file.
  - feat/cloudflare-security-audit: `agents/pilot.md:145-149` and `skills/pilot-concluding/SKILL.md` step 7 and :92. S4 and S6 edit step 9 (:84-87), so expect a plain merge there.
- Owner flip (A1): #268 guessed the lander. The pilot is the one writer of `step` (`agents/pilot.md:326`). The lander's allow list (`deck/lander.mjs:41-53`) gives it no `deck_status`, `gh` or `git`.
- Line bar friction: `server-routes.mjs` 799 and `store-runs.mjs` 799, against the 800 bar in `deck/test/facades.test.mjs`. Any route or record field costs a line found elsewhere.
- Pending line 8 (itm_5619077251d0, fenced command blocks): clashes with the one-line, 300-char step (`store-steps.mjs:61-68`, `runs.mjs:726`). If the user takes it, the pilot asks them between an inline span plus a shell word and a multi-line `command` field.
