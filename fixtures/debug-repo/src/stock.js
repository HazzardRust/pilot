'use strict';

/**
 * What to reorder once `sales`, each `{ sku, qty }`, come off `products`, each
 * `{ sku, stock, min }`: one `{ sku, order }` per product left below its minimum,
 * ordering enough to bring it back to that minimum, in product order.
 */
function restockList(products, sales) {
  const left = products.map((p) => ({ sku: p.sku, stock: p.stock, min: p.min }));
  for (const sale of sales) {
    const row = left.find((r) => r.sku === sale.sku);
    if (row) row.stock -= sale.qty;
  }
  return left.filter((r) => r.stock < r.min).map((r) => ({ sku: r.sku, order: r.min - r.stock }));
}

module.exports = { restockList };
