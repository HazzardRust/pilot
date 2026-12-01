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

test('PLANTED.md carries one line per seed, four in all', () => {
  const planted = fs.readFileSync(path.join(FIXTURE, 'PLANTED.md'), 'utf8');
  assert.equal(planted.split(/\r?\n/).filter((line) => line.startsWith('- ')).length, 4);
});
