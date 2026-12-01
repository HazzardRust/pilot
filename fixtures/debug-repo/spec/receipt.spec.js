'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { formatMoney } = require('../src/money');
const { formatReceipt } = require('../src/receipt');

test('a price prints as pounds and pence', () => {
  assert.equal(formatMoney(1250), '£12.50');
});

test('a receipt opens with the shop and closes with the total', () => {
  const rows = formatReceipt([
    { name: 'mug', price: 450, qty: 2 },
    { name: 'tea', price: 180, qty: 1 },
  ]).split('\n');
  assert.equal(rows[0], 'Corner Shop');
  assert.equal(rows.at(-1), 'Total  £10.80');
});
