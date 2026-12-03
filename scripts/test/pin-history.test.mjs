// pin-history S1 (spec 1, 5; L6): the prompt pins carry one number each. A raise's reason goes
// in its commit message, so no test file keeps a dated line saying one number moved to another.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIRS = ['scripts/test', 'deck/test'];
const HISTORY = /\b(raised|lowered) (it|the [\w-]+'s)\b|to the measured\b/;

test('no pin test carries a history line', () => {
  const hits = [];
  for (const dir of DIRS) {
    for (const name of fs.readdirSync(path.join(ROOT, dir)).filter((file) => file.endsWith('.test.mjs'))) {
      const lines = fs.readFileSync(path.join(ROOT, dir, name), 'utf8').split('\n');
      lines.forEach((line, i) => {
        if (/^\s*\/\//.test(line) && HISTORY.test(line)) {
          hits.push(`${dir}/${name}:${i + 1} is a pin history line; put a raise's reason in the commit message (ADR NNNN)`);
        }
      });
    }
  }
  assert.deepEqual(hits, []);
});
