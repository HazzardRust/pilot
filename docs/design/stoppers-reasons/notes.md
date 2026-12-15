# Design notes: stoppers-reasons

## Live probe, 2026-12-05

A read-only node one-liner over `~/.claude/pilot/handoff-trace.jsonl{,.old}` and `wrapper.log{,.old}`.

**Trace**: 1249 rows, the first at 2026-11-26T10:54:21.878Z (a `deck started` row). It holds 5 `deck started` rows, each with a different root.

**C6**: 9 rows (letgo 5, failed 4). None carries `reason`.

**C7**: 39 lines (ECONNREFUSED 27, TimeoutError 12), from 2026-11-20T03:58 to 2026-12-05T02:36.

The refusals, by seconds to the next `deck started` row:

| Gap to next `deck started` | Refusals | What it means |
| --- | --- | --- |
| 0.3 to 2.8 s | 10 | lane and mod pairs about 1 s apart: the deck was starting |
| none | 11 | stamped 11-20 to 11-23, before the trace began |
| 10152 to 22969 s | 6 | 12-03 07:23 to 10:57: the deck was down, with its last start 27 h earlier |

The handoff-trace architect's "25 of 37 are deck starting" counted the lane and mod pairs without checking the gap.
