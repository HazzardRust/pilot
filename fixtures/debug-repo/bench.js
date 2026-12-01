'use strict';

// Times the weekly sales report for two shops with the same number of order lines:
// the corner shop sells 8 SKUs, the market stall 4000. Prints "<ms> fast" and "<ms> slow".
const { salesBySku } = require('./src/report');

const LINES = 20000;

function orders(skus) {
  const out = [];
  for (let i = 0; i < LINES; i += 4) {
    const order = [];
    for (let j = i; j < i + 4; j++) order.push({ sku: `sku-${j % skus}`, price: 100 + (j % 7), qty: 1 + (j % 3) });
    out.push(order);
  }
  return out;
}

function time(input) {
  const start = process.hrtime.bigint();
  salesBySku(input);
  return Number(process.hrtime.bigint() - start) / 1e6;
}

const corner = orders(8);
const stall = orders(4000);
console.log(`${time(corner).toFixed(1)} fast`);
console.log(`${time(stall).toFixed(1)} slow`);
