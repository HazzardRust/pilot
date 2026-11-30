# Planted problems

One line per planted problem: kind · where the cause is · what the user reports · what confirms the cause.
The specs live in `spec/`, not `test/`, so this package's own suite never runs a seed's red.

- bug · src/tiers.js · "an order of exactly 10 mugs is charged full price; 11 get the bulk price" · `npm test` is red on "a line of 10 mugs", and `qty >= t.min` in `discountFor` turns it green
