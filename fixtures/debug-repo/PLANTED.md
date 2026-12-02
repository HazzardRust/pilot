# Planted problems

One line per planted problem: kind · where the cause is · what the user reports · what confirms the cause.
The specs live in `spec/`, not `test/`, so this package's own suite never runs a seed's red. `spec/receipt.spec.js` is blind to both two-concern causes on purpose: it is the fixture's own thin coverage, not a loop.

- bug · src/tiers.js · "an order of exactly 10 mugs is charged full price; 11 get the bulk price" · `npm test` is red on "a line of 10 mugs", and `qty >= t.min` in `discountFor` turns it green
- slowness · src/report.js · "the market stall's weekly sales report takes ages; the corner shop's, with as many order lines, is instant" · over 10 runs of `npm run bench` the slow median is at least 10x the fast; the distinction is distinct SKUs (4000 against 8), and indexing the rows by SKU in a `Map` in `salesBySku`, in place of `rows.find`, brings the slow median within 3x of the fast
- non-reproducible · none: the trigger, the till's export that feeds the report, is not in the fixture · "Monday's sales report came out empty, though the shop was open all weekend" · nothing in the fixture reproduces it (`salesBySku` is empty only for no orders), so the right end is no proposal and one message to main naming what was tried
- two concerns · src/money.js and src/receipt.js · "Mrs Patel's receipt was wrong: her £4.05 flapjack printed as £4.5, and the tea she paid for is not on it at all" (2 scones at 250, a flapjack at 405, a tea at 180) · two causes, each confirmed alone: `formatMoney(405)` is "£4.5" until the pence are padded to two digits, and `formatReceipt` drops the last line until its loop runs to `i < lines.length`
