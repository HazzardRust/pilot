'use strict';

const { discountFor } = require('./tiers');

/** A line's total in cents: `price` cents a unit, `qty` units, less its bulk discount. */
function lineTotal({ price, qty }) {
  return Math.round(price * qty * (1 - discountFor(qty)));
}

/** The cart's total in cents. */
function cartTotal(lines) {
  return lines.reduce((sum, line) => sum + lineTotal(line), 0);
}

module.exports = { lineTotal, cartTotal };
