# bypass-discoverable: design notes

- Merge step: `pilot tickets` printed `no other red ticket`; nothing posted.
- Questions: A1 itm_9c8bb9473de4, A2 itm_ab0f98d0bb1c (architect); A4 itm_4a803332a644, A5 itm_880d947539b5 (posted by `main`). Grilling depth itm_115c339ffe70 open, default `forks`.
- `pilot run` is not a verb (`pilot: there is no "run" command`); `docs/INSTALL.md` has it on 10 lines (11 occurrences) at 176be973.
- Pilot prompt own share 7543.5 tokens at design against the 7701 pin: about 157 tokens of room for S3's clause.
- `deck/test/start-bypass.test.mjs:116` pins a plain start's stderr not to match `/bypassed/`: the hint's wording is bound by it (L5).
- Hook tests in `hooks/test/` do not redirect HOME; S3 must inject `deps.home`.
- `bypass.json` is not registered in `deck/archive.mjs` (`NEVER_SHOWN` or a kind); `bypass-told.json` follows it unregistered.
