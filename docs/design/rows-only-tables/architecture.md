# rows-only-tables: a pipe table without a delimiter row renders as a table

Ticket `itm_f7cc175f6541` · base `hazzardrust-pilot` (176be973) · proposal `itm_b65ca49b2f58` · ADR NNNN

## Overview

- **What changes**: A table written as pipe rows without a dashes line now shows as a table on the deck.
- **Why**: "the web ui doesnt render markdown tables properly in threads. i just see raw text".
- **What you'll notice**: Replies that showed raw pipe rows now show ruled tables, old replies too. Every other text
  looks exactly as before.
- **Can it be undone**: Two-way door; a revert restores the old rendering. It touches only how the deck web page
  draws text.

## 1. Problem

"the web ui doesnt render markdown tables properly in threads. i just see raw text, the syntax just doesnt convert to
tables at all." The problem analyst scanned the store export with the repo's `renderMarkdown`: 8922 texts, 200 with a
delimiter-row table (all 200 render), 211 with pipe-row runs, of which 9 stay raw. All 9 are a header row then data
rows with no delimiter row, e.g. `itm_77a2410270b3` replies 4 and 8 (2026-12-07), posted that way by an agent.
`deck/ui/markdown.mjs:236-244`: "Without a row this is text". Confirmed on a scratch deck: the verbatim reply gives
`<p>ESTIMATE (USD/mo):<br />| Line | How | Low |...`; the same text with a delimiter row gives a `<table>`.

## 2. Spec

| # | Behaviour | Evidence and bar |
| --- | --- | --- |
| 1 | 2+ consecutive lines, each trimmed starting and ending with `\|`, of equal cell count (2+ cells, A2), render as a table whose first row is `<thead>`, the rest `<tbody>`; a paragraph line directly above (no blank line) ends the paragraph. In replies, bodies, previews, rail and slice table alike. | Test, red then green: `renderMarkdown` of the `itm_77a2410270b3` reply's shape contains `<table><thead><tr><th>Line</th>` and 1 `<table>`. Scratch deck: POST that reply, GET the thread, `<table>` count 2 -> 3. |
| 2 | practitioner: renderer maintainer's corpus diff — on the whole store export only rows-only texts change. | QA script over a fresh export prints texts, changed, changed-and-rows-only, delimiter-texts-changed: changed equals changed-and-rows-only (9 of 8922 at the analyst's export), delimiter-texts-changed 0 of 200. Existing table tests pass unedited. |
| 3 | Not table-shaped stays as today: a lone `\|..\|` row; two edge rows of unequal width; `a \| b` lines without edge pipes; single-cell `\| x \|` rows (A2); pipe rows inside a fence. | 1 test per case, output equal to today's literal string (5 cases). |
| 4 | An edge row directly above a delimiter-row table stays text and the table below renders as today (`\|x\|y\|`, `\|h\|h\|`, `\|--\|--\|`, `\|1\|2\|`). | Test: output equals today's `<p>\|x\|y\|</p><table>...`, 0 empty `<tbody></tbody>`. |
| 5 | A later row of another width ends a rows-only table; it and what follows read as before (A3). | Test: 2-row table then `<p>` of the third row. |
| 6 | Escape-first and linear time hold. | Hostile battery passes with 2 rows-only hostile inputs added (script tag in a cell, `javascript:` link in a cell); 8000 lines alternating `\| a \| b \|` / `\| a \| b \| c \|` render in < 5000 ms, as the existing pin. |

## 3. Findings

- `deck/ui/markdown.mjs:197` `splitRow`: strips optional edge pipes, splits on `|`; reused unchanged.
- `:213` `looksLikeTableHead`: head + delimiter of equal width, O(1). `:227` `isBodyRow`: any pipe line not a block
  or the next head. `:255` `startsATable`: head and one body row, O(1) by design (the 2026-09-22 hang, `:246-253`).
- `:267` `readTable`: builds `<table><thead>...<tbody>` from `start + 2`. Cells go through `renderInline` (rule 1).
- `startsATable` is the one "is there a table here" question, asked at `:400` (block start), `:362` (paragraph end),
  `:335` (list-item continuation). Extending it covers all three; the pilot confirmed the three callers.
- Callers of `renderMarkdown`: `render-parts.mjs:149` replies, `render-pages.mjs:479` bodies, `render-cards.mjs:166`
  previews (source cut at 6 lines), `render-rail.mjs:155`, `render-parts.mjs:258` slice table. No client renderer.
- `deck/test/markdown.test.mjs:237-398` the table tests (S11); `:346` the linear-time pin (< 5000 ms at 8000 lines);
  `:47` the output whitelist, which already allows `table|thead|tbody|tr|th|td`.
- `deck/ui/deck.css:1239-1241` styles `.md table`; no CSS change needed.
- CI red at 176be97 is a cancelled duplicate PR run; the push run at the same sha is green (gh run list).

**Seams** (deepening pass): the block readers fail the deletion test as seams of their own (each has one caller,
`renderMarkdown`), so they stay internal and the one seam is the module's export. Nothing folded.

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| `renderMarkdown` (deck/ui/markdown.mjs) | `renderMarkdown(text): string` | the rows-only head check beside the delimiter head, inside `startsATable` / `readTable` | in-process, pure |

## 4. Ubiquitous language

- **Edge row**: a line that, trimmed, starts and ends with `|` and splits into 2+ cells.
- **Rows-only table**: 2+ consecutive edge rows of equal width, not followed by a delimiter row; first row is the head.
- **Delimiter table**: the GFM shape already supported, head then a `| --- |` row of the same width.
- **Width**: a row's cell count after `splitRow`.

## 5. Locked decisions

- **L1** Fix in the renderer, at read time (analyst F1; fixes the 9 stored texts). Rejected: inserting the delimiter
  row at write (old 9 stay raw, edits sent text); refusing such posts; rule text for agents only.
- **L2** One table question: `startsATable` answers both shapes, `readTable` reads both, so block start, paragraph end
  and list continuation agree (pilot (a)). Rejected: a separate rows-only reader, a second question to keep in step.
- **L3** Every check stays O(1) per line: rows-only head looks at lines `i` and `i+1` only, plus `looksLikeTableHead`
  on each. Rejected: validating the whole run's width up front, a lookahead the 2026-09-22 hang forbids.
- **L4** A delimiter table wins: a rows-only head is refused when `i` or `i+1` is a delimiter head (spec 4), so no
  text that renders a delimiter table today changes. Rejected: letting the first edge row claim the head.
- **L5** Edge pipes are required for rows-only (unlike delimiter tables): `a | b` prose and logs stay text.
- **L6** Rows-only body rows are edge rows of the head's width; a delimiter table's body rule (`isBodyRow`) is
  unchanged. Rejected: one shared body rule, which would change delimiter-table output (spec 2).
- **L7** Alignment is not inferred; cells render as `<th>`/`<td>` like a delimiter table's.

## 6. Assumed decisions

- **A1** QA environment: a scratch deck seeded from `pilot store export`, thread `itm_77a2410270b3`, plus the corpus
  diff over that export; the live deck is untouched. Trades: the live deck is seen only after landing. Rejected: QA
  on the live deck, which writes into it. Posted as `itm_6328e3116e38`.
  Verdict: stands — assumed: scratch deck seeded from the store export, itm_6328e3116e38 open
- **A2** A rows-only table needs 2+ cells per row; `| x |` lines stay text. Trades: a one-column rows-only table stays
  raw (none of the 9 is). Rejected: 1 column, which turns pipe-art boxes into tables. Posted as `itm_9d2072340ebd`.
  Verdict: stands — assumed: 2+ cells per row, single-cell rows stay text, itm_9d2072340ebd open
- **A3** A later row of another width ends the table there; it and what follows read as before. Trades: one stray
  raw row under a table. Rejected: the whole run stays raw, so one typo un-tables everything. Posted as `itm_e44e6d4b37ef`.
  Verdict: stands — assumed: a later row of other width ends the table there, itm_e44e6d4b37ef open
- red team: an edge row above a delimiter table (`|x|y|` over `|h|h|`, `|--|--|`) would be claimed as a rows-only
  head and leave a head-only table with empty `<tbody>`, changing a delimiter text. Changed: L4, spec 4.
- red team: a bodyless delimiter head (`| a | b |`, `| --- | --- |`) is two equal edge rows, so a naive rule draws a
  table of dashes and breaks `markdown.test.mjs:318` and the `:346` pin (0 tables). L4's `i` check keeps it text.
- red team: a rows-only head at a preview cut (6 source lines) gives a shorter table, never an empty one, because 2
  rows are required. Attacked the paragraph-end call (`:362`) with a rows-only run under a paragraph: it now breaks
  there, which is spec 1; checked it changes only texts with 2 equal edge rows, which spec 2's diff measures.
- red team: alternating widths `|a|b|` / `|a|b|c|` make each line a failed head check, O(1) each; spec 6 pins it.

## 7. Out of scope

The Rune app's renderer (pulldown-cmark, GFM; likely shows these raw too, unverified); column alignment; escaped
pipes; changing what agents are told to write; CSS.

## 8. Slices

Width 1; longest stem 1

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | A pipe table without a delimiter row renders as a table | 1, 2, 3, 4, 5, 6 | `deck/ui/markdown.mjs`, `deck/test/markdown.test.mjs`, `docs/adr/NNNN-rows-only-tables.md` (new) | – | typescript, security | [S1](slices/S1.md) |

S1 is the walking skeleton and the whole feature: the renderer change reaches every page through `renderMarkdown`.
Spec 2's corpus diff is QA evidence on the integration branch (the export holds the user's data; it is not committed).

## 9. Acceptance evidence

On a scratch deck seeded from the store export (A1):

1. Open thread `itm_77a2410270b3`: replies 4 and 8 show ruled tables, head row bold; post the verbatim reply again:
   `<table>` count in the GET goes 2 -> 3 (1). Screenshot looked at.
2. Corpus diff over the export: changed equals changed-and-rows-only, 0 of 200 delimiter texts changed (2).
3. `node --test deck/test/markdown.test.mjs`: the shape cases (3, 4, 5), hostile battery and time pin (6) green.

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | `slice/rows-only-tables-s1` | – | – | – | 1-6 |
| rows-only-tables | planned | `feat/rows-only-tables` | – | – | S1 | 1-6 |
