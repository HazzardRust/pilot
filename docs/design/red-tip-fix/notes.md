# Design notes: red-tip-fix

- opportunity-analyst c64d44f: `gate (ubuntu-latest)`, `(windows-latest)`, `(macos-latest)` all failure; the one failing test in the ubuntu log is `the shell rule holds everywhere` (scripts/test/agents-worktrees.test.mjs). `rune-deck` success. Read 2026-12-03 with `gh run view --job <id> --log-failed`.
- deck-store-speed 4940d653 is its plan only; its red was the vocabulary guard on design docs.
- `pilot integrate --dir <feat>` with no branch was the first spec-5 design. `baseOf` (integrate.mjs:364-374) reads the base from run.json, which feat lacks at Gate 1 (step 4's deck_status names no worktree), so it falls back to the pilot branch and would merge it into a chained feat. Replaced by L8.
- `ledgerHome(home)` is null inside the suite unless `home` is passed: the six test files that post a gate1 stay green under L9 without edits.
- Gate runs on PRs only for `feat/**` heads' targets; a push to `feat/` starts nothing. The first red a plan can show is the feature PR the deck opens at gate1.
