---
status: proposed
date: 2026-12-12
tags: [deck, markdown, tables, rows-only-tables]
supersedes: []
superseded_by: []
paths: [deck/ui/markdown.mjs, deck/test/markdown.test.mjs, docs/design/rows-only-tables/architecture.md]
---
# A pipe table without a delimiter row renders as a table

The deck's renderer drew a table only from the GFM shape, a head row then a `| --- |` delimiter row. Agents also post
tables as pipe rows with the delimiter row left out; on the analyst's store export 9 of 8922 texts did, all a head row
then data rows, and each showed as raw text on its thread. We decided that two or more consecutive edge rows of one
width render as a table, read at render time, so the 9 stored texts are fixed too.

## Decision

- **L1** Fix in the renderer, at read time. Rejected: inserting the delimiter row at write (the stored texts stay raw,
  and an edit sends back text the author never wrote); refusing such posts; rule text for agents only.
- **L2** One table question: `startsATable` answers both shapes and `readTable` reads both, so block start, paragraph
  end and list continuation agree. Rejected: a separate rows-only reader, a second question to keep in step.
- **L3** Every check stays O(1) per line: a rows-only head looks at lines `i` and `i+1` only, plus `looksLikeTableHead`
  on each. Rejected: validating the whole run's width up front, a lookahead the 2026-09-22 hang forbids.
- **L4** A delimiter table wins: a rows-only head is refused when line `i` or `i+1` is a delimiter head, or opens with
  a delimiter cell (a delimiter row gone wrong, such as `| --- | notdash |`), so no text that renders a delimiter
  table, or that reads as a botched one, changes. Rejected: letting the first edge row claim the head.
- **L5** Edge pipes are required for rows-only, unlike delimiter tables: `a | b` prose and logs stay text.
- **L6** Rows-only body rows are edge rows of the head's width that are not a delimiter head; a delimiter table's body
  rule (`isBodyRow`) is unchanged. Rejected: one shared body rule, which would change delimiter-table output.
- **L7** Alignment is not inferred; cells render as `<th>` and `<td>` like a delimiter table's, through the same
  `renderInline` pass, so the escape-first rule holds unchanged.

## Assumed

- **A2** A rows-only table needs 2+ cells per row; `| x |` lines stay text. Trades: a one-column rows-only table stays
  raw. Rejected: 1 column, which turns pipe-art boxes into tables.
- **A3** A later row of another width ends the table there; it and what follows read as before. Trades: one stray raw
  row under a table. Rejected: the whole run stays raw, so one typo un-tables everything.

## Consequences

- Replies that showed raw pipe rows now show ruled tables, old replies too, on every surface that calls
  `renderMarkdown` (replies, bodies, previews, the rail, the slice table).
- A text with two equal-width edge rows that its author meant as text now renders as a table; the corpus diff over
  the store export measures how many.
- A rows-only table whose first or second row opens with a cell of dashes only (`| - | 3 |`) stays text.
