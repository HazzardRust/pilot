---
status: superseded
date: 2026-12-07
tags: [hooks, status-line, context]
supersedes: []
superseded_by: [NNNN]
paths: [docs/design/statusline-token-count/architecture.md, hooks/context-usage-statusline.js, hooks/lib/guard-status.js, deck/rune/src/regions/usage.rs]
---
# The status line shows the context as a token count, banded on the guard's marks

The status line's `ctx` figure was a percentage of a context window the user cannot see, and Claude Code 2.1.337 takes `used_percentage` against about 400,000 tokens while `context_window_size` says 1,000,000, so the figure read about 2.5 times high. The context-size guard already reads a token count (#221) and its notices name one ("Context 230k tokens"), so the line and the guard spoke different units.

We decided that the `ctx` segment shows a count, `ctx 84k`, never a percentage:

- The count is `context_window.current_usage`'s input, cache-creation and cache-read tokens summed (`contextTokens`). With no `current_usage` it is the last assistant usage in the payload's `transcript_path`, sized by its model; with neither, the segment is left out. `shownCount(data)` in `hooks/context-usage-statusline.js` is the whole rule.
- It is formatted by `guard-status`'s `tokens` and coloured by its `colourFor`, the guard's marks (`marksFor`): green below the advisory mark (225,000), yellow from it, bold red from the hard mark (260,000), both scaled down for a known window under 256,000. One formatter and one set of bands, so the line and the guard's notices print the same figure in the same colour.
- The window is not shown (`ctx 84k`, not `ctx 84k/1M`): the window is the number that misled.
- `ses` and `wk` stay percentages; they are real percentages of plan limits.

**Unchanged**: the state file keeps `ctx` as a percentage and stores only `current_usage`'s count as a deck entry's `tokens`. The transcript fallback is display only, so the guard's hand-off rule for an entry with no count is untouched. The deck usage page still shows a percentage with its own 80/90/95 bands.

Rejected: a local formatter in the status line (it would drift from the guard); keeping the percentage bands for the count (they need the unknown window); switching the deck usage page too (doubles the run; a follow-on ticket if wanted).

**Trade-off**: the line and the deck usage page now use different units, and the 95% red-background band is gone from `ctx`.
