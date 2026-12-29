/** One look per folder (press-slow): a view compares folders tens of thousands of times, and each spelling is worked out once a second at most. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { repoKey, sameRepo } from '../items.mjs';

test('comparing the same two folders again and again looks at the disk once each, one of them gone', (t) => {
  const here = fs.mkdtempSync(path.join(os.tmpdir(), 'repo-key-'));
  t.after(() => fs.rmSync(here, { recursive: true, force: true }));
  const gone = path.join(here, 'gone');
  t.mock.method(performance, 'now', () => 1_000);
  const resolved = t.mock.method(path, 'resolve');
  const opened = t.mock.method(fs.realpathSync, 'native');
  for (let i = 0; i < 100; i += 1) assert.equal(sameRepo(here, gone), false);
  assert.deepEqual([resolved.mock.callCount(), opened.mock.callCount()], [2, 2]);
});

test('a folder made as a link after it was asked for has its target\'s key a second later', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'repo-key-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const target = path.join(dir, 'target');
  const link = path.join(dir, 'link');
  fs.mkdirSync(target);
  let now = 10_000;
  t.mock.method(performance, 'now', () => now);
  assert.notEqual(repoKey(link), repoKey(target));
  fs.symlinkSync(target, link, 'junction');
  now += 1_000;
  assert.equal(repoKey(link), repoKey(target));
});
