# plain-words: design notes

- Merge: none. `pilot tickets` printed "no other red ticket" (2026-12-14).
- Exemplar: QA's reply on itm_be8263281036 at 2026-12-14T11:52:22Z, read from the deck store. Its parts are a preface line ("Answer below…"), then Straight answer, Better, Worse or costlier, How sure, My read, then an offer to make any row specific. The gate2 body it answered opened with `Security: approve`, then assumed decisions, hiccups and a table full of shas and paths.
- Caveman: read by a docs explorer through the GitHub API and raw URLs at 221ffca9. The fetch tool gave a summary, not raw bytes, so the artefact quotes no caveman text.
- Grammar-line count: main counted 4 files with the phrase on one line. 8 hold it once wrapped lines are counted (§3).
- Overlap: feat/fewest-user-steps's diff against the base (`git diff --stat`, 2026-12-14) touches neither `deck/gate2-evidence.mjs` nor `scripts/pr-overview.mjs`. S1, S2, S3 and S6 are free of it. S4 and S5 wait on it.
- Friction, `pilot base` by cwd (2026-12-14): run in the repository root `C:/Users/jrylk/Projects/pilot` it printed `base feat/cloudflare-security-audit 36102bf0 (concluding itm_8f357ba59816) (CI pending at 36102bf)`. Run in the design worktree `C:/Users/jrylk/Projects/pilot-design-plain-words` it printed `base hazzardrust-pilot 7dcfb9a3 (CI red at 7dcfb9a: gate (ubuntu-latest))`. Main confirmed that the root's answer is the base. Run `pilot base` from the root only.
- Stray wait: a mistyped `pilot wait --item itm_PLACEHOLDER` was started and stopped by its PID (27576).
