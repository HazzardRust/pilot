'use strict';

const { lineTotal, cartTotal } = require('./cart');
const { formatMoney } = require('./money');

const SHOP = 'Corner Shop';

/** The receipt for `lines` (`{ name, price, qty }`): the shop, one row per line, then the total. */
function formatReceipt(lines) {
  const rows = [SHOP];
  for (let i = 0; i < lines.length - 1; i++) {
    const { name, qty } = lines[i];
    rows.push(`${qty} x ${name}  ${formatMoney(lineTotal(lines[i]))}`);
  }
  rows.push(`Total  ${formatMoney(cartTotal(lines))}`);
  return rows.join('\n');
}

module.exports = { formatReceipt };
