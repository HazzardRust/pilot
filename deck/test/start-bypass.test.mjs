/** bypass-opt-in S1 (spec 2, 4, 6): an opted-in start's argv, title and stderr. `spawn` is a recorder; homes and repos are temp. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { run } from '../../bin/pilot.mjs';
import { repoKey, setBypass } from '../../scripts/bypass.mjs';
import { rulesRoot } from '../../scripts/reach.mjs';
import { startArgs } from '../run-env.mjs';
import { openPilot } from '../session.mjs';

const NOTHING = { level: 'nothing', chosen: true };
const CLAUDE = 'C:/Program Files/Claude/claude.exe';

/** A temp directory of the test's own, removed after it. */
const aTemp = (t, prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};

/** A real git repository with a subdirectory, removed after the test. */
const aRepo = (t) => {
  const dir = aTemp(t, 'pilot-start-bypass-repo-');
  const init = spawnSync('git', ['init', '-q', dir], { encoding: 'utf8', windowsHide: true });
  assert.equal(init.status, 0, init.stderr);
  fs.mkdirSync(path.join(dir, 'sub'));
  return dir;
};

/** A `spawn` that records what it was asked and starts nothing. */
const aRecorder = () => {
  const calls = [];
  const spawn = (command, args, options) => {
    calls.push({ command, args, options });
    return { on() {}, unref() {} };
  };
  return { calls, spawn };
};

/** Today's argv at reach `nothing` under `home`, written out word by word. */
const todays = (home) => ['--add-dir', rulesRoot({ home }), '--agent', 'pilot:pilot', '--settings', path.join(home, '.claude', 'pilot', 'start-settings.json')];

test("an opted-in repo's argv carries the flag once, at the end", (t) => {
  const home = aTemp(t, 'pilot-start-bypass-home-');
  const repo = aRepo(t);
  setBypass(repo, true, { home });

  const args = startArgs(NOTHING, { home, env: {}, repo });

  assert.deepEqual(args, [...todays(home), '--permission-mode', 'bypassPermissions']);
});

test("a repo without an opt-in keeps today's argv", (t) => {
  const home = aTemp(t, 'pilot-start-bypass-home-');
  const repo = aRepo(t);
  const other = aRepo(t);

  assert.deepEqual(startArgs(NOTHING, { home, env: {} }), todays(home), 'no repo, no bypass.json');
  assert.deepEqual(startArgs(NOTHING, { home, env: {}, repo }), todays(home), 'a repo, no bypass.json');
  setBypass(other, true, { home });
  assert.deepEqual(startArgs(NOTHING, { home, env: {}, repo }), todays(home), 'a repo not opted in');
  assert.deepEqual(startArgs(NOTHING, { home, env: {} }), todays(home), 'no repo, with a bypass.json');
});

test('openPilot titles an opted-in repo\'s window "pilot (bypassed)" and any other "pilot"', (t) => {
  const home = aTemp(t, 'pilot-start-bypass-home-');
  const opted = aRepo(t);
  const plain = aRepo(t);
  setBypass(opted, true, { home });
  const { calls, spawn } = aRecorder();
  const deps = { spawn, platform: 'win32', env: { PATH: 'C:/Windows' }, claude: CLAUDE, home, reach: NOTHING };

  openPilot(path.join(opted, 'sub'), deps);
  openPilot(plain, deps);

  const [bypassed, today] = calls.map((call) => call.args);
  assert.equal(bypassed[3], '"pilot (bypassed)"');
  assert.deepEqual(bypassed.slice(-2), ['--permission-mode', 'bypassPermissions']);
  assert.equal(today[3], '"pilot"');
  assert.ok(!today.includes('--permission-mode'), 'no mode on a plain repo');
});

/** Runs `pilot --dir <dir> start` on a recorder, answering stderr; the cwd it changes is restored. */
const pilotStart = async (t, dir, deps) => {
  let stderr = '';
  const cwd = process.cwd();
  const before = process.exitCode;
  t.mock.method(process.stderr, 'write', (chunk) => {
    stderr += chunk;
    return true;
  });
  const lines = [];
  t.mock.method(console, 'log', (line) => lines.push(line));
  try {
    await run(['--dir', dir, 'start'], deps);
    return { stderr, lines, code: process.exitCode ?? 0 };
  } finally {
    process.chdir(cwd);
    process.exitCode = before;
    t.mock.restoreAll();
  }
};

test('pilot start says an opted-in start once on stderr, and nothing for another repo', async (t) => {
  const home = aTemp(t, 'pilot-start-bypass-home-');
  const opted = aRepo(t);
  const plain = aRepo(t);
  setBypass(opted, true, { home });
  const { spawn } = aRecorder();
  const deps = { spawn, platform: 'win32', env: { PATH: 'C:/Windows' }, claude: CLAUDE, home, reach: NOTHING };

  const said = await pilotStart(t, path.join(opted, 'sub'), deps);
  const quiet = await pilotStart(t, plain, deps);
  const printed = await pilotStart(t, opted, { ...deps, platform: 'linux' });

  const line = `pilot start: permissions bypassed in ${repoKey(opted)}\n`;
  assert.equal(said.code, 0);
  assert.equal(said.stderr.split(line).length - 1, 1, said.stderr);
  assert.doesNotMatch(quiet.stderr, /bypassed/);
  // Off Windows the printed line is the bypassed start, and stderr says so once (L4).
  assert.match(printed.lines.join('\n'), / --permission-mode bypassPermissions$/);
  assert.equal(printed.stderr.split(line).length - 1, 1, printed.stderr);
});
