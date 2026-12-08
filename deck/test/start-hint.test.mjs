/** bypass-discoverable S1 (spec 2): `pilot start` says the bypass hint once, at a terminal. `spawn` is a recorder; homes and repos are temp. */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { run } from '../../bin/pilot.mjs';
import { bypassHint } from '../../scripts/bypass.mjs';
import { aRepo, aTemp } from '../../scripts/test/bypass-fixture.mjs';

const NOTHING = { level: 'nothing', chosen: true };

/** Runs `pilot --dir <dir> start` on a recorder, answering stderr; the cwd it changes is restored. */
const pilotStart = async (t, dir, deps) => {
  let stderr = '';
  const cwd = process.cwd();
  const before = process.exitCode;
  t.mock.method(process.stderr, 'write', (chunk) => {
    stderr += chunk;
    return true;
  });
  try {
    await run(['--dir', dir, 'start'], deps);
    return { stderr, code: process.exitCode ?? 0 };
  } finally {
    process.chdir(cwd);
    process.exitCode = before;
    t.mock.restoreAll();
  }
};

const depsFor = (home) => ({
  spawn: () => ({ on() {}, unref() {} }),
  platform: 'win32',
  env: { PATH: 'C:/Windows' },
  claude: 'C:/Program Files/Claude/claude.exe',
  home,
  reach: NOTHING,
});

test('start prints the hint once at a terminal, then none', async (t) => {
  const home = aTemp(t, 'pilot-start-hint-home-');
  const repo = aRepo(t);
  const deps = { ...depsFor(home), isTTY: true };

  const first = await pilotStart(t, repo, deps);
  const second = await pilotStart(t, repo, deps);

  assert.equal(first.code, 0);
  assert.equal(first.stderr.match(/^pilot start: pilot bypass on, /gm)?.length, 1, first.stderr);
  assert.doesNotMatch(first.stderr, /bypassed/);
  assert.doesNotMatch(second.stderr, /pilot bypass on/, second.stderr);
});

test('start says nothing, and marks nothing, when stderr is not a terminal', async (t) => {
  const home = aTemp(t, 'pilot-start-hint-home-');
  const repo = aRepo(t);

  const quiet = await pilotStart(t, repo, { ...depsFor(home), isTTY: false });

  assert.doesNotMatch(quiet.stderr, /pilot bypass on/);
  assert.match(bypassHint(repo, 'start', { home }), /pilot bypass on/, 'still untold');
});
