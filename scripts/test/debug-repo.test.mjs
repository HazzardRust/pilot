/**
 * debugging-workflow spec 9: `fixtures/debug-repo/` seeds four problems, one line each in `PLANTED.md`,
 * and its own spec goes red on the seeded bug, the 10-mug line, as planted. The fixture's specs live in
 * `spec/`, outside this package's test glob, so only this test runs them, in a child of their own.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const FIXTURE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'fixtures', 'debug-repo');

test("the debug repo's cart spec fails on the 10-mug line and only there", () => {
  // Without NODE_TEST_CONTEXT, or the inner node --test reads itself as nested and reports nothing readable.
  const { NODE_TEST_CONTEXT, ...env } = process.env;
  const run = spawnSync(process.execPath, ['--test', '--test-reporter=tap', 'spec/cart.spec.js'], {
    cwd: FIXTURE,
    env,
    encoding: 'utf8',
    timeout: 30_000,
    windowsHide: true,
  });
  assert.equal(run.status, 1, `the seeded bug keeps the spec red:\n${run.stdout}${run.stderr}`);
  const failed = run.stdout.split(/\r?\n/).filter((line) => /^\s*not ok \d+ - /.test(line));
  assert.deepEqual(
    failed.map((line) => line.replace(/^\s*not ok \d+ - /, '')),
    ['a line of 10 mugs gets the 10% bulk price'],
  );
  assert.match(run.stdout, /^# pass 2$/m, 'the small order and the 60 line pass');
});

test('PLANTED.md carries one line per seed, five in all, the unreported sibling last', () => {
  const planted = fs.readFileSync(path.join(FIXTURE, 'PLANTED.md'), 'utf8');
  const seeds = planted.split(/\r?\n/).filter((line) => line.startsWith('- '));
  assert.deepEqual(
    seeds.map((line) => line.split(' · ')[0]),
    ['- bug', '- slowness', '- non-reproducible', '- two concerns', '- latent'],
  );
  assert.deepEqual(seeds[4].split(' · ').slice(1, 3), ['src/stock.js', 'not reported'], 'nobody reports the sibling');
});

/**
 * Median wall time in ms of each `[fn, input]` job over `runs` rounds, after one warm-up each. The jobs
 * run interleaved, one of each per round, so load from a parallel suite lands on every job alike and
 * the ratios between the medians hold where separately timed medians would drift apart.
 */
function medians(jobs, runs = 10) {
  for (const [fn, input] of jobs) fn(...input);
  const times = jobs.map(() => []);
  for (let i = 0; i < runs; i++) {
    jobs.forEach(([fn, input], j) => {
      const start = process.hrtime.bigint();
      fn(...input);
      times[j].push(Number(process.hrtime.bigint() - start) / 1e6);
    });
  }
  return times.map((t) => {
    t.sort((a, b) => a - b);
    return (t[(runs - 1) >> 1] + t[runs >> 1]) / 2;
  });
}

test('the unreported sibling, restockList, is slow by distinct SKUs, and a Map index is the cause', () => {
  const require = createRequire(import.meta.url);
  const { restockList } = require(path.join(FIXTURE, 'src', 'stock.js'));
  // The bench's own workload: a shop of `skus` products and 40000 sales spread across them.
  const { shelves: shop } = require(path.join(FIXTURE, 'bench.js'));
  const corner = shop(8);
  const stall = shop(4000);

  // The fix PLANTED.md names: the same list, with the per-sale lookup through a Map by SKU.
  const indexed = (products, sales) => {
    const left = new Map(products.map((p) => [p.sku, { ...p }]));
    for (const sale of sales) {
      const row = left.get(sale.sku);
      if (row) row.stock -= sale.qty;
    }
    return [...left.values()].filter((r) => r.stock < r.min).map((r) => ({ sku: r.sku, order: r.min - r.stock }));
  };
  assert.deepEqual(indexed(...stall), restockList(...stall), 'the Map version is a drop-in for the shipped one');
  assert.ok(restockList(...stall).length > 0, 'the stall needs restocking, so the bench times real work');

  const [fast, slow, fixedSlow] = medians([[restockList, corner], [restockList, stall], [indexed, stall]]);
  assert.ok(slow >= 10 * fast, `the 4000-SKU median ${slow.toFixed(2)} ms is at least 10x the 8-SKU ${fast.toFixed(2)} ms`);

  // Against the shipped fast median, the bench's stock-fast: the indexed version's own 4000-to-8 ratio is
  // near 3x from cache effects alone, so it would measure the machine, not the cause. All three are timed
  // interleaved above, so a busy machine slows them together.
  assert.ok(
    fixedSlow <= 3 * fast,
    `indexed, the 4000-SKU median ${fixedSlow.toFixed(2)} ms is within 3x the shipped 8-SKU ${fast.toFixed(2)} ms`,
  );
});
