'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { cartTotal } = require('../src/cart');

test('a small order pays full price', () => {
  assert.equal(cartTotal([{ price: 450, qty: 3 }]), 1350);
});

test('a line of 10 mugs gets the 10% bulk price', () => {
  assert.equal(cartTotal([{ price: 450, qty: 10 }]), 4050);
});

test('a line of 60 gets the 20% bulk price', () => {
  assert.equal(cartTotal([{ price: 100, qty: 60 }]), 4800);
});
