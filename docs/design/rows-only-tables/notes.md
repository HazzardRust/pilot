# Design notes: rows-only-tables

- The rows-only head check must refuse when line `i` is a delimiter head (bodyless `| a | b |` / `| --- | --- |`):
  both lines are edge rows of equal width, and without the refusal the `:346` linear-time pin's 4000 bodyless heads
  become one table of dashes. It must also refuse when `i+1` is a delimiter head, or an edge row above a delimiter
  table becomes a head-only table.
- `isBodyRow` stays as is: a delimiter table's body admits any pipe line, a rows-only body only edge rows of the head's
  width. Sharing the rule would change delimiter-table output, which spec 2's corpus diff forbids.
- Behaviour 1's fixture: write the reply's shape (header `| Line | How | Low | Expected | High | Verified |` under
  `ESTIMATE (USD/mo):`, 2+ data rows) by hand; do not paste the user's stored figures.
- Spec 2's corpus diff: render each export text with the base's and the branch's `markdown.mjs` (two imports) and
  count; it is QA's script in a scratch directory, not a committed file.
