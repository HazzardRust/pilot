/**
 * Named test files are a selected run (fundamentalist-evidence S1, L3): `npm test -- <file>` takes no gate
 * slot and starts no cargo step, so `pilot evidence` can run one file per process without queueing or
 * building rune.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const { runGate } = await import('../gate.mjs');

/** The slot calls and spawned commands of one outermost gate run over `args`, every step stubbed. */
function gateRun(t, args) {
  // The gate's own env would skip cargo for another reason; this run is the outermost one.
  for (const name of ['PILOT_GATE_HOME_STORE', 'PILOT_TEST_SCOPE', 'PILOT_GATE_SLOT']) {
    const was = process.env[name];
    delete process.env[name];
    t.after(() => (was === undefined ? delete process.env[name] : (process.env[name] = was)));
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-named-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const stream of [process.stdout, process.stderr]) t.mock.method(stream, 'write', () => true);
  const spawned = [];
  let slots = 0;
  const status = runGate(args, {
    cwd: dir,
    spawn: (command, args) => (spawned.push(command), { status: 0 }),
    slot: () => (slots++, { slot: 0, release() {} }),
    read: () => [],
    deckPid: () => null,
    homeStore: path.join(dir, 'deck.json'),
    which: () => 'C:/bin/cargo.exe',
    platform: 'win32',
    bound: () => undefined,
    stale: () => undefined,
    hold: () => ({ release() {} }),
  });
  t.mock.restoreAll();
  return { slots, spawned, status };
}

test('named test files are a selected run', (t) => {
  const { slots, spawned, status } = gateRun(t, ['a.test.mjs']);
  assert.equal(slots, 0, 'the slot stub was called');
  assert.deepEqual(spawned, [process.execPath], 'only the node --test run was spawned');
  assert.equal(status, 0);
});

test("a flag's value is not a named test file", (t) => {
  const { slots, spawned } = gateRun(t, ['--test-reporter', 'spec']);
  assert.equal(slots, 1, 'a full run takes its slot');
  assert.ok(spawned.includes('C:/bin/cargo.exe'), 'and runs cargo');
});
