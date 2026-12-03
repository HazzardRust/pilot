import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { countVoided } from '../voided-after-deck.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtures = path.join(here, 'fixtures', 'voided');
const linesOf = (name) => readFileSync(path.join(fixtures, name), 'utf8').split('\n');

test('a voided neighbour is counted after the deck call', () => {
  assert.deepEqual(countVoided(linesOf('after.jsonl')).after, { n: 2, nv: 1 });
});

test('a call before the deck call and a batch with none are not voids', () => {
  assert.deepEqual(countVoided(linesOf('before.jsonl')).before, { n: 1, nv: 0 });
  assert.deepEqual(countVoided(linesOf('no-deck.jsonl')), { after: { n: 0, nv: 0 }, before: { n: 0, nv: 0 } });
});

const run = (...args) => {
  try {
    return { code: 0, out: JSON.parse(execFileSync(process.execPath, [path.join(here, '..', 'voided-after-deck.mjs'), ...args], { encoding: 'utf8' })) };
  } catch (err) {
    return { code: err.status, out: null };
  }
};

test('the window bounds the files', () => {
  const late = run(fixtures, '--since', '2026-12-01T00:00:00Z');
  assert.deepEqual(late.out, { files: 3, after: { n: 2, nv: 1 }, before: { n: 0, nv: 0 }, rate: 0.5 });
  const early = run(fixtures, '--since', '2026-11-01T00:00:00Z', '--until', '2026-12-01T00:00:00Z');
  assert.deepEqual(early.out, { files: 3, after: { n: 0, nv: 0 }, before: { n: 1, nv: 0 }, rate: null });
  assert.equal(run(fixtures).code, 2);
  assert.equal(run(fixtures, '--since', 'yesterday').code, 2);
});
