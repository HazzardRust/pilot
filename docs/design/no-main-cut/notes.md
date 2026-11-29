# no-main-cut design notes

- Research children (read-only, Sonnet): restack/prBase/lineage trace; status-write PR path; prune selection; evidence runner env; handback hook. Their path:line findings are folded into `architecture.md` §3.
- The landed-pr-closed trees are gone from `git worktree list` now; their names come from `docs/design/landed-pr-closed/run.json:13-57`.
- `handback-send-enforce` is Claude Code's, not this plugin's: 0 hits outside `docs/design/*/run.json`.
- F7 is half-confirmed: the coverage cell goes through `gateEnv`, which sets `PILOT_BRANCH`, so S6 reproduces before it fixes.
- `afterGreen` / `land-adr.mjs` were weighed for job 2 and left: they serve `feat/` bases too.
