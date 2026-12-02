'use strict';

/** Cents as pounds for a receipt: 1250 -> "£12.50". */
function formatMoney(cents) {
  return `£${Math.floor(cents / 100)}.${cents % 100}`;
}

module.exports = { formatMoney };
