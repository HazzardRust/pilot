# Design notes: autonomy-analysis

Raw measures behind §3, taken 2026-12-03 read-only. They are starting points for S1, not the ledger.

| Measure | Result | How |
| --- | --- | --- |
| `classifier.log` span and verdicts | 639 rows, 2026-11-21T11:59Z to 2026-12-03T07:59Z; 593 no-verdict, 23 refused [Undermining Oversight], 22 [Destructive or Unwanted Actions], 1 [Unauthorized Access] | parse each JSON line, tally `verdict` and `reason` prefix |
| `deck.json` items by `resolvedBy` | 1790 items: pilot 905, deck 198, architect 151, qa 48, problem-analyst 12, auditor 3 | tally `resolvedBy` |
| Friction rows | 115 run records with friction, 2968 rows, 254 `kind: drain` | `docs/design/*/run.json` `friction` on `hazzardrust-pilot` 21821b4d |
| `handoff-trace.jsonl` | 1074 rows from 2026-11-26 | `wc -l` |

Night of 2026-12-03, friction rows named in the ticket: deck-store-speed (voided calls re-issued alone, sizes 6 and 2;
deck-written notes holding the turn, size 9), rune-polish (parallel `pilot worktrees add` leaves a tree untagged;
view-pool flake), author-passthrough (`pilot wait` exiting on a slow `/api/health`, size 2; two questions closed on the
20-min default, size 2).

The opportunity analyst's case contract, read on `origin/feat/opportunity-analyst` d910d2ab:
`agents/pilot-opportunity-analyst.md:3,17-19`; the pilot's handover routing `agents/pilot.md:82-85`.
