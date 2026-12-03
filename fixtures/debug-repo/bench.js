'use strict';

// Times the weekly sales report for two shops with the same number of order lines:
// the corner shop sells 8 SKUs, the market stall 4000. Prints "<ms> fast" and "<ms> slow".
// Then times the restock list for the same two shops with as many sales: "<ms> stock-fast", "<ms> stock-slow".
const { salesBySku } = require('./src/report');
const { restockList } = require('./src/stock');

const LINES = 20000;
const SALES = 40000;

function orders(skus) {
  const out = [];
  for (let i = 0; i < LINES; i += 4) {
    const order = [];
    for (let j = i; j < i + 4; j++) order.push({ sku: `sku-${j % skus}`, price: 100 + (j % 7), qty: 1 + (j % 3) });
    out.push(order);
  }
  return out;
}

// Exported so scripts/test/debug-repo.test.mjs times the same workload.
function shelves(skus) {
  const products = Array.from({ length: skus }, (_, i) => ({ sku: `sku-${i}`, stock: 30, min: 20 }));
  const sales = Array.from({ length: SALES }, (_, j) => ({ sku: `sku-${(j * 7919) % skus}`, qty: 1 + (j % 3) }));
  return [products, sales];
}

function time(fn, ...input) {
  const start = process.hrtime.bigint();
  fn(...input);
  return Number(process.hrtime.bigint() - start) / 1e6;
}

module.exports = { shelves };

if (require.main === module) {
  const corner = orders(8);
  const stall = orders(4000);
  console.log(`${time(salesBySku, corner).toFixed(1)} fast`);
  console.log(`${time(salesBySku, stall).toFixed(1)} slow`);
  console.log(`${time(restockList, ...shelves(8)).toFixed(1)} stock-fast`);
  console.log(`${time(restockList, ...shelves(4000)).toFixed(1)} stock-slow`);
}
