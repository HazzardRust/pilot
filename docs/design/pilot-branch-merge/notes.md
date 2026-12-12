# pilot-branch-merge: design notes

- 2026-12-08 moot check: PR #159 is electrical-sales', not this repo's (this repo's #159 is lineage-slow-git). The path: the user asked in chat to land another session's commit on `pilot`; no rule covered it, the pilot improvised a host merge in a compound command; `hooks/permission-refuse.js` refused and posted `itm_2714e6171917`; the owner merged on GitHub at 09:59:49.
- The user chose A on `itm_2017824578aa`: a pilot rule, no hook carve-out (L1).
- Start-prompt budget at design: pilot own share 7548 / 7701 (`node scripts/measure-prompt.mjs`). bypass-discoverable adds one clause at `agents/pilot.md:168` (≈ 14 tokens).
- `pilot-branch-rules.test.mjs:29-30` forbids `/gh pr merge/` and `/standing rule/` anywhere in pilot prose: the sentence must not name the command it forbids.
