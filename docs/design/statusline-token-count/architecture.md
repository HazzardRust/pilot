# statusline-token-count: the status line shows context as a token count

## Overview

- **What changes**: The status line shows the context as a token count, `ctx 84k`, not `ctx 21%`. Without usage figures the count comes from the transcript; without either, the context is left out. The colour follows the guard's marks.
- **Why**: The percentage is of a window the user cannot see, and Claude Code changed it under us, so the figure read 2.5x high. A count means the same whatever the window.
- **What you'll notice**: `ctx 84k` where `ctx 21%` was: yellow from 225k, bold red from 260k, the counts the guard's notices name. `ses` and `wk` stay percentages.
- **Can it be undone**: Two-way door. Only the rendered line changes. The state file and the deck usage page read what they read today.

## 1. Problem

The status line's `ctx` figure is a percentage of a context window. The user cannot see which window. Claude Code 2.1.337 takes `used_percentage` against about 400,000 tokens while `context_window_size` says 1,000,000. The guard already reads a token count (PR #221, 7c05110c). The status line still shows the percentage, so the line and the guard's notices ("Context 230k tokens") use different units. The user: "can we change that status line to just show token count".

## 2. Spec

Lines 1-3 of the ticket landed in #221. Every line below is *assumed* (the user chose no grilling, L1).

| # | Behaviour | Evidence | Bar |
| --- | --- | --- | --- |
| 4 | The `ctx` segment shows the count from `context_window.current_usage` (input + cache creation + cache read, #221's `contextTokens`) as `ctx 84k`, with no `%`. | test: a captured-shape payload summing 84,000 → `ctx 84k`, and the ctx segment has no `%`; red before. look: a live `pilot start` session's line reads `ctx <n>k` | 1 of 1; live figure within 5k of `/context`'s total *practitioner: Claude Code's own `/context` count is the outside check* |
| 5 | With no `current_usage`, the count is the last assistant usage in the payload's `transcript_path`. With neither, the `ctx` segment is left out. Never a `%` of an unknown window. | test: payload with only `used_percentage` and a fixture transcript of 120,000 → `ctx 120k`; with no `transcript_path` → line has no `ctx` | 2 of 2; 0 lines with `ctx …%` |
| 6 | *(implied)* The `ctx` colour follows the guard's marks: green below the advisory (225,000), yellow from it, bold red from the hard mark (260,000), scaled for a known small window as `marksFor` scales. *practitioner: a status line's colour should change where the agent is told to act* | test: 224,999 green, 225,000 yellow, 260,000 bold red; a 200,000-window payload yellow at 144,000 | 4 of 4 |
| 7 | *(implied)* `ses` and `wk` stay percentages. The state file keeps `ctx` as a percentage, so the alert hook and the deck usage page are unchanged. | test: `Opus repo \| ctx 8k \| ses 42% \| wk 61%`; existing state-file tests unchanged and green | 0 state tests edited |

## 3. Findings

- `hooks/context-usage-statusline.js:245-257` `buildLine(data, ctx, limits, deckNumber)` pushes `segment('ctx', ctx)`, a percentage with the 80/90/95 bands (`colorFor`, :210). `main()` (:300-345) computes `ctx` (`computePercentage`), `limits` and `count` (`contextTokens`, from #221) and passes `ctx` to `buildLine`.
- `contextTokens(data)` (#221) → `{ tokens, window }` from `current_usage` and `context_window_size`. It is the count the guard reads from the deck entry.
- `hooks/lib/guard-status.js:21` `tokens(count)` formats `84k`/`1M` and is exported. `colourFor(used, size)` (:30) bands on `marksFor(size)` from the guard, by a call-time `require`. It is not exported. The subagent rows use both.
- `hooks/lib/transcript-tail.js:87` `lastAssistantUsage(file)` → `{ model, tokens } | null`, tail-bounded at 4 MB, null on any failure. The guard's pilot fallback uses it (`context-size-guard.js:327`).
- `hooks/lib/model-windows.js` `windowFor(model)` sizes a model's window for `marksFor`.
- Loading `context-size-guard.js` from the status line process costs about 36 ms (measured on this machine, `node -e` require timing).
- `deck/usage.mjs:105-177` and `deck/rune/src/regions/usage.rs:26-43` read `entry.ctx` as a percentage with their own 80/90/95 bands. The Rust doc comment says those bands are the status line's. After this run that is false.
- Tests pinning `ctx N%`: `hooks/test/context-usage.test.js:507, 864, 872-882, 986`.
- `pilot base` printed `feat/handoff-trace`, which lacks #221 and carries a red glossary pin. The deck refused a gate1 over that red, so the run is cut from `origin/hazzardrust-pilot` (60573486), which holds #221 (A1).

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| status line render (`hooks/context-usage-statusline.js`) | `shownCount(data)`, `buildLine(data, count, limits, deckNumber)` | the transcript fallback; the ctx segment's format and colour | local-substitutable (reads a transcript file; tests pass a fixture path) |
| guard display (`hooks/lib/guard-status.js`) | `tokens(count)`, `colourFor(used, size)` | the guard's marks as bands | in-process |

Deletion test: `guard-status`'s `tokens` and `colourFor` serve the subagent rows and now the main line, so deleting them spreads the bands to two callers. They stay. No fold changes code, so there is no fold slice.

## 4. Ubiquitous language

- **Count**: tokens in the context at the last request: `current_usage`'s three input fields summed, or the transcript's last assistant usage. Never a percentage.
- **Marks**: the guard's advisory and hard token counts (`marksFor`). The status line's colour bands.
- **ctx segment**: the `ctx …` part of the status line.

## 5. Locked decisions

- **L1** Depth: no grilling (user, itm_76ff1c1ac48b). No design question is posted. Every decision below is assumed and goes to the verdict pass.
- **L2** Reuse `guard-status`'s `tokens` and `colourFor` rather than a second formatter, so the line and the guard's notices print the same figure. Rejected: a local formatter in the status line file, which would drift from the guard.
- **L3** The run's ADR is `docs/adr/NNNN-statusline-token-count.md`: the status line shows a count banded on the guard's marks.

## 6. Assumed decisions

- **A1** The base is `hazzardrust-pilot` (60573486), not `feat/handoff-trace` as `pilot base` printed: the deck refuses a gate1 on the glossary red inherited from handoff-trace, and the pilot branch holds #221 (default of itm_f26ee4cb6a63, unanswered). Trade-off: this run does not stack on handoff-trace; handoff-trace changes no file S1 owns (checked: only `GLOSSARY.md` and `GLOSSARY-LOG.md` among the run's neighbours). Rejected: `feat/handoff-trace` plus a merge of the pilot branch (the first cut, f7f44fe4), refused at gate1; fixing the glossary pin here, outside the ask.
  Verdict: overturned: the deck refuses a gate1 on the red inherited from feat/handoff-trace; re-cut on hazzardrust-pilot, which holds #221 — assumed, itm_f26ee4cb6a63 open
  published as statusline-token-count: origin/{design,feat}/statusline-tokens hold the superseded cut, left untouched — assumed, the force-push question went unanswered twice
- **A2** `ses` and `wk` stay percentages. They are real percentages of plan limits. Rejected: switching them too, which has no count to show.
  Verdict: stands — the ticket's own default; rate-limit figures are real percentages
- **A3** The deck usage page stays a percentage. Its Rust doc comment (`usage.rs:26`) is corrected to stop claiming the status line's bands. Trade-off: the page and the line use different units. Rejected: switching the page too, which doubles the run (Rust page, `deck/usage.mjs`, its tests). That is a follow-on ticket if wanted.
  Verdict: stands — the user asked for the status line only; no queued ticket changes the usage page
- **A4** The colour bands are the guard's marks: 3 bands (green, yellow, bold red), with the 95% red background dropped. Trade-off: no fourth band. Rejected: keeping the % bands, which need the unknown window.
  Verdict: stands — one set of marks for guard and status line; the user's complaint was a figure that disagreed with the guard
- **A5** The transcript fallback is display only. It is not stored as the deck entry's `tokens`. Trade-off: the chain's `pastAdvisoryAt` still answers null (hand off) for an entry with no count. Rejected: storing it, which changes #221's hand-off rule.
  Verdict: stands — storing the fallback would move pastAdvisoryAt, outside the ask
- **A6** The window is not shown (`ctx 84k`, not `ctx 84k/1M`). Rejected: showing it, because the window is the number that misled.
  Verdict: stands — the user's words are "just show token count", and the window is the unreliable number

## 7. Out of scope

- The deck usage page's unit (A3).
- The state file's shape and the alert hook.
- The guard's marks themselves.

## 8. Slices

Width 1; longest stem 1

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | The status line shows context as a token count | 4, 5, 6, 7 | `hooks/context-usage-statusline.js`, `hooks/lib/guard-status.js`, `hooks/test/context-usage.test.js`, `deck/rune/src/regions/usage.rs` (comment only), `docs/adr/NNNN-statusline-token-count.md` (new) | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S1](slices/S1.md) |

red team: attacked S1's first behaviour against `context-usage.test.js`. Four existing tests assert `ctx N%` (:507, :864, :872-882, :986) and break by design, so the test file is owned by S1 and the edits are named in its Done. Attacked the call-time `require` cycle (`guard-status` → guard → `guard-status`): it already runs for the subagent rows, so no new cycle. Attacked a `/clear`: `current_usage` is null and the new transcript has no assistant record, so the segment is left out (spec 5), not the old count. Attacked `buildLine`'s signature change: `main()` and the tests are its only callers (`git grep buildLine`). No seam is half-built across slices (one slice).

## 9. Acceptance evidence

1. In a live `pilot start` session the status line reads `Opus <repo> | ctx <n>k | ses <p>% | wk <p>% | D<n>`, with no `%` after the count (spec 4, 7).
2. `/context` in the same session gives a total within 5k of `<n>k` (spec 4).
3. Right after `/clear`, the line has no `ctx` until the first reply, then shows a count (spec 5).
4. `node --test hooks/test/context-usage.test.js` passes, including the band edges at 225k and 260k (spec 5, 6).

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 4, 5, 6, 7 |
| statusline-token-count | planned | feat/statusline-token-count | – | – | S1 | 4-7 |
