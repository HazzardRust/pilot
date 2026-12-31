/**
 * Issue #252: a run is live only while its pid is the process that registered it. After a
 * reboot Windows handed a dead run's pid to an audio service, and the run stayed live for days:
 * `pilot update` refused, every session in the repository was taken for a pilot session, and the
 * tab could not be removed. A process that started after the run did cannot be its session.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { isLive, liveRuns, vouchFor } from '../runs.mjs';
import { readDeck, writeDeck } from '../store-core.mjs';
import { deckOnAPort, tempDeck } from '../testUtils.mjs';
import { main as update } from '../../scripts/update.mjs';

const { registerRun, removeDeck } = await import('../store.mjs');

const NOW = Date.parse('2026-12-10T12:00:00.000Z');
const HOUR = 60 * 60 * 1000;
const PID = 11008;
const run = (startedAt, pid = PID) => ({ id: 'run_000000000001', repo: 'C:\\work', pid, startedAt: new Date(startedAt).toISOString() });
/** A table holding `pid` started `startedAt`, as `processTable` reads it at `NOW`. */
const tableWith = (startedAt, pid = PID) => () => [{ pid, ppid: 4, name: 'x.exe', command: '', ageS: (NOW - startedAt) / 1000 }];
const noTable = () => assert.fail('the process table is not read');
/** The options `isLive` takes, everything injected: an alive pid, booted a day ago, and a fresh memory. */
const opts = (over = {}) => ({ alive: () => true, now: NOW, bootedAt: NOW - 24 * HOUR, self: { pid: 1, uptime: () => 0 }, verdicts: new Map(), ...over });

test('an alive pid whose process started after the run did is not live', () => {
  assert.equal(isLive(run(NOW - 2 * HOUR), opts({ table: tableWith(NOW - HOUR) })), false);
});

test('an alive pid whose process started before the run did is live, and so is one inside the slack', () => {
  assert.equal(isLive(run(NOW - 2 * HOUR), opts({ table: tableWith(NOW - 3 * HOUR) })), true, 'the client starts before it registers');
  assert.equal(isLive(run(NOW - 2 * HOUR), opts({ table: tableWith(NOW - 2 * HOUR + 30_000) })), true, 'clock skew and coarse etime');
});

test('a dead pid is not live, whatever the table says', () => {
  assert.equal(isLive(run(NOW - 2 * HOUR), opts({ alive: () => false, table: noTable })), false);
});

test('a table that throws leaves the run live, and that answer is not remembered', () => {
  const verdicts = new Map();
  const broken = () => {
    throw new Error('powershell is not there');
  };
  assert.equal(isLive(run(NOW - 2 * HOUR), opts({ table: broken, verdicts })), true, 'a broken query never turns off a real run');
  assert.equal(isLive(run(NOW - 2 * HOUR), opts({ table: tableWith(NOW - HOUR), verdicts })), false, 'the next question asks again');
});

test('a pid missing from the table, or a startedAt that is not a date, leaves the run live', () => {
  assert.equal(isLive(run(NOW - 2 * HOUR), opts({ table: () => [] })), true);
  assert.equal(isLive({ ...run(NOW), startedAt: 'yesterday' }, opts({ table: noTable })), true);
});

test('a run that began before the machine booted is not live, and no table is read for it', () => {
  assert.equal(isLive(run(NOW - 48 * HOUR), opts({ table: noTable })), false);
});

test("this process's own pid is timed by its own uptime, with no table read", () => {
  const self = { pid: PID, uptime: () => HOUR / 1000 };
  assert.equal(isLive(run(NOW - 2 * HOUR), opts({ self, table: noTable })), false, 'it started an hour ago, after the run');
  assert.equal(isLive(run(NOW - HOUR / 2), opts({ self, table: noTable })), true);
});

test('a verdict is remembered while the pid lives, and forgotten when it dies', () => {
  const verdicts = new Map();
  let reads = 0;
  const table = () => (reads++, tableWith(NOW - HOUR)());
  assert.equal(isLive(run(NOW - 2 * HOUR), opts({ table, verdicts })), false);
  assert.equal(isLive(run(NOW - 2 * HOUR), opts({ table, verdicts })), false);
  assert.equal(reads, 1, 'a start never changes, so it is read once');
  isLive(run(NOW - 2 * HOUR), opts({ alive: () => false, table, verdicts }));
  assert.equal(verdicts.size, 0);
});

test('a run this process saw register is live without a table read', () => {
  const verdicts = new Map();
  vouchFor(run(NOW - 2 * HOUR), verdicts);
  assert.equal(isLive(run(NOW - 2 * HOUR), opts({ table: noTable, verdicts })), true);
});

test('liveRuns reads the table once for all of its runs', () => {
  let reads = 0;
  const rows = [...tableWith(NOW - 3 * HOUR, 20)(), ...tableWith(NOW - HOUR, 21)()];
  const table = () => (reads++, rows);
  const live = liveRuns([run(NOW - 2 * HOUR, 20), run(NOW - 2 * HOUR, 21)], opts({ table }));
  assert.deepEqual(live.map((r) => r.pid), [20]);
  assert.equal(reads, 1);
});

/** Registers a run on `pid`, then rewrites its start to `startedAt`: a record left by a session that is gone. */
function ghost(repo, pid, startedAt) {
  const { id } = registerRun({ repo, pid });
  const deck = readDeck();
  deck.runs.find((r) => r.id === id).startedAt = startedAt;
  writeDeck(deck);
  return id;
}

const REPO = path.resolve('D:/work/pilot');

test('a ghost whose pid this process inherited is off ?live=1, and the tab can be removed', async (t) => {
  const base = await deckOnAPort(t);
  ghost(REPO, process.pid, '2020-01-01T00:00:00.000Z');
  const { runs } = await (await fetch(`${base}/api/runs?live=1`)).json();
  assert.deepEqual(runs, [], 'a hook in that repository is not told it is a pilot session');
  assert.doesNotThrow(() => removeDeck(REPO));
});

test('a real session registered now is still on ?live=1 and still keeps its tab', async (t) => {
  const base = await deckOnAPort(t);
  const { id } = registerRun({ repo: REPO, pid: process.pid });
  const { runs } = await (await fetch(`${base}/api/runs?live=1`)).json();
  assert.deepEqual(runs.map((r) => r.id), [id]);
  assert.throws(() => removeDeck(REPO), /live session/);
});

test('a pid handed to a process started after the run is not live, read from the real process table', async (t) => {
  tempDeck(t);
  const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' });
  t.after(() => child.kill());
  await new Promise((resolve) => child.once('spawn', resolve));
  // Ten minutes before the child started, and after this machine booted unless it booted in the last ten.
  ghost(REPO, child.pid, new Date(Date.now() - 10 * 60 * 1000).toISOString());
  assert.deepEqual(liveRuns(readDeck().runs), []);
});

/** `pilot update`'s exit code and stderr against an install of 0.9.9 its marketplace also offers, the live check left to the store. */
async function updateExit(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-update-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const plugins = path.join(home, '.claude', 'plugins');
  fs.mkdirSync(plugins, { recursive: true });
  const entry = { scope: 'user', installPath: path.join(plugins, 'cache', 'pilot', 'pilot', '0.9.9'), version: '0.9.9' };
  fs.writeFileSync(path.join(plugins, 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: { 'pilot@pilot': [entry] } }));
  const err = [];
  const code = await update([], { env: {}, home, run: async () => ({ exitCode: 0, stdout: '', stderr: '' }), stdout: () => {}, stderr: (s) => err.push(s) });
  return { code, err: err.join('') };
}

test('pilot update is not refused by a ghost run, and is refused by a real one', async (t) => {
  tempDeck(t);
  ghost(REPO, process.pid, '2020-01-01T00:00:00.000Z');
  assert.doesNotMatch((await updateExit(t)).err, /session is open/, 'the ghost does not hold the update');

  registerRun({ repo: path.resolve('D:/work/other'), pid: process.pid });
  const refused = await updateExit(t);
  assert.equal(refused.code, 1);
  assert.match(refused.err, /session is open/, 'a session registered now still holds it');
});
