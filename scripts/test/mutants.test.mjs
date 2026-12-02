/**
 * The line mutant (fundamentalist-evidence S2; spec 1, A2): one operator per line, the first one outside a string,
 * a comment or a regular expression literal, or else the line's `if (…)` condition negated.
 */

import { lineMutant } from '../mutants.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';

test('one operator per line, never inside a string', () => {
  assert.deepEqual(lineMutant('if (a === b) return;'), { col: 6, from: '===', to: '!==' });
  assert.equal(lineMutant("'a === b'"), null);
  assert.equal(lineMutant('"a && b" + `c || d`'), null);
  assert.equal(lineMutant("const s = 'it\\'s < x'; // a === b"), null);
  assert.equal(lineMutant('/* a < b */ f(x)'), null);
  assert.equal(lineMutant('const ok = /a===b/.test(s);'), null);
  assert.equal(lineMutant('const s = `a ${b} === c`;'), null);
});

test('each operator in the table swaps to its pair', () => {
  const swaps = [
    ['a !== b', '!==', '==='], ['a == b', '==', '!='], ['a != b', '!=', '=='],
    ['a < b', '<', '<='], ['a <= b', '<=', '<'], ['a > b', '>', '>='], ['a >= b', '>=', '>'],
    ['a && b', '&&', '||'], ['a || b', '||', '&&'], ['return true;', 'true', 'false'], ['return false;', 'false', 'true'],
  ];
  for (const [line, from, to] of swaps) assert.deepEqual(lineMutant(line), { col: line.indexOf(from), from, to }, line);
});

test('a longer punctuator is never split into a table operator', () => {
  for (const line of ['const f = (x) => x;', 'a >>= 1;', 'x = a << 2;', 'a &&= b;', 'a ||= b;', 'const trueish = 1;', 'y = x.true;', 'class A { #true = 1; }']) {
    assert.equal(lineMutant(line), null, line);
  }
  assert.deepEqual(lineMutant('const f = (x) => x > 1;'), { col: 19, from: '>', to: '>=' });
});

test('a line with no operator negates its if condition', () => {
  assert.deepEqual(lineMutant('  if (ready(x)) go();'), { col: 2, from: 'if (ready(x))', to: 'if (!(ready(x)))' });
  assert.equal(lineMutant('  if (ready(x'), null, 'an unclosed condition is not mutated');
  assert.equal(lineMutant('const x = 1;'), null);
  assert.equal(lineMutant(''), null);
});
