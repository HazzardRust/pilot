/** process-gc spec 7: a daemon reports its memory, and an idle one stays small. */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { DAEMON_FLAGS } from '../tools.mjs';
import { deckOnAPort, freePort, tempDeck } from './../testUtils.mjs';

const DAEMON = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'daemon.mjs');
// Idle rss rose as the start graph grew (195 files on 2026-12-23, 238 a week later) and with node 26.15.0: loading
// that code grows V8's young space, which an idle deck never gives back. `DAEMON_FLAGS` holds it down. On Linux, node
// 26.15.0, 2026-12-30, at ff3b1554: 92.0 to 92.3 MB without the flag, 84.3 to 85.5 with it.
// 2027-01-01, ubuntu 24.04 in a container: 93.8 to 94.8 MB on node 26.15.0 and 92.6 to 97.1 on 22.13.0; with no fetch
// client loaded (http.mjs) and the idle starter thread ended, 84.4 to 85.4 and 76.8 to 84.6.
const CEILING_MB = process.env.CI ? 96 : 104;
const CEILING = CEILING_MB * 1024 * 1024;

const healthAt = async (base) => (await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(2000) })).json();

test('health reports rss', async (t) => {
  const base = await deckOnAPort(t);
  const { rss } = await healthAt(base);
  assert.ok(Number.isInteger(rss) && rss > 0, `rss was ${rss}`);
});

test(`a fresh idle daemon stays under ${CEILING_MB} MB`, async (t) => {
  const dir = tempDeck(t);
  const port = await freePort();
  const child = spawn(process.execPath, [...DAEMON_FLAGS, DAEMON, '--leash', String(process.pid)], {
    env: { ...process.env, PILOT_DECK_DIR: dir, PILOT_DECK_PORT: String(port) },
    stdio: 'ignore',
  });
  t.after(() => {
    child.kill();
  });
  const base = `http://127.0.0.1:${port}`;
  // Listening first: sampling before the daemon serves would measure nothing.
  let health;
  for (let i = 0; i < 100 && !health; i += 1) {
    health = await healthAt(base).catch(() => null);
    if (!health) await sleep(100);
  }
  assert.ok(health, 'the daemon never answered');
  await sleep(5000);
  const { rss } = await healthAt(base);
  t.diagnostic(`idle rss ${rss} bytes (${(rss / 1024 / 1024).toFixed(1)} MB)`);
  assert.ok(rss < CEILING, `idle rss ${rss} is past ${CEILING}`);
});
