'use strict';

const { lineTotal } = require('./cart');

/**
 * Units sold and takings in cents per SKU over `orders`, each an array of lines
 * `{ sku, price, qty }`, in the order each SKU first sold.
 */
function salesBySku(orders) {
  const rows = [];
  for (const order of orders) {
    for (const line of order) {
      let row = rows.find((r) => r.sku === line.sku);
      if (!row) {
        row = { sku: line.sku, qty: 0, takings: 0 };
        rows.push(row);
      }
      row.qty += line.qty;
      row.takings += lineTotal(line);
    }
  }
  return rows;
}

module.exports = { salesBySku };
