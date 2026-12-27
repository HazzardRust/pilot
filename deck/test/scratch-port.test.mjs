/**
 * `freePort` lets its port go before the daemon binds it, so another process can take it in
 * between (installed-commit S3). Each test takes it in that gap by wrapping `net.createServer`
 * in this process: closing the probe leaves a real listener on its port.
 */
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';

import './no-open.mjs';
import { startScratch } from '../scratch.mjs';
import { DECK_HOST } from '../tools.mjs';

/** Takes the port of the first `times` probes as each closes; `count` is how many probes were made. */
function takingPorts(t, times) {
  const real = net.createServer;
  const holders = [];
  const probes = { count: 0 };
  t.mock.method(net, 'createServer', (...args) => {
    const probe = real(...args);
    probes.count += 1;
    if (probes.count > times) return probe;
    const close = probe.close.bind(probe);
    probe.close = (done) => {
      const { port } = probe.address();
      return close(() => {
        const holder = real((socket) => socket.destroy());
        holders.push(holder);
        holder.listen(port, DECK_HOST, done);
      });
    };
    return probe;
  });
  t.after(() => holders.forEach((holder) => holder.close()));
  return probes;
}

/** Ends the deck by its own pid and waits until it is gone: Windows holds its open log until then. */
async function end(pid) {
  try {
    process.kill(pid);
    for (let tries = 0; tries < 50; tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      process.kill(pid, 0);
    }
  } catch {
    /* gone */
  }
}

/**
 * Points the temp directory, and so every scratch dir, at a fresh one; `env` is set beside it. The pids
 * pushed to `started` are ended before it is removed.
 */
function ownTmp(t, env = () => ({})) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-port-tmp-'));
  const saved = Object.fromEntries(['NODE_OPTIONS', 'TEMP', 'TMP', 'TMPDIR'].map((name) => [name, process.env[name]]));
  Object.assign(process.env, { TEMP: tmp, TMP: tmp, TMPDIR: tmp }, env(tmp));
  const started = [];
  t.after(async () => {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    for (const pid of started) await end(pid);
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  return { started, scratchDirs: () => fs.readdirSync(tmp).filter((name) => name.startsWith('pilot-scratch-')) };
}

test('a scratch deck whose port is taken before it starts takes another', async (t) => {
  const { started } = ownTmp(t);
  const probes = takingPorts(t, 1);
  const deck = await startScratch();
  started.push(deck.pid);
  t.after(() => fs.rmSync(path.join(os.tmpdir(), `pilot-scratch-${deck.pid}.json`), { force: true }));
  const response = await fetch(`${deck.url}/api/health`, { signal: AbortSignal.timeout(2000) });
  assert.equal((await response.json()).pid, deck.pid);
  assert.equal(probes.count, 2);
});

test('a port that was asked for is not swapped', async (t) => {
  const { scratchDirs } = ownTmp(t);
  const free = net.createServer();
  await new Promise((resolve) => free.listen(0, DECK_HOST, resolve));
  const { port } = free.address();
  await new Promise((resolve) => free.close(resolve));
  const probes = takingPorts(t, Infinity);
  await assert.rejects(startScratch({ port }), /it exited with code 1/);
  assert.equal(probes.count, 1);
  assert.deepEqual(scratchDirs(), []);
});

test('a deck that exits says why, and one not held out of its port is not tried again', async (t) => {
  // The spawned daemon inherits the --require, which logs two lines and exits before it listens.
  const { scratchDirs } = ownTmp(t, (tmp) => {
    const preload = path.join(tmp, 'exits.cjs');
    fs.writeFileSync(preload, "require('fs').writeFileSync(require('path').join(process.env.PILOT_DECK_DIR, 'deck.log'), 'first\\nthe last line\\n'); process.exit(3);\n");
    return { NODE_OPTIONS: `--require "${preload.replaceAll('\\', '/')}"` };
  });
  const probes = takingPorts(t, 0);
  await assert.rejects(startScratch(), /it exited with code 3: the last line$/);
  assert.equal(probes.count, 1);
  assert.deepEqual(scratchDirs(), []);
});

test('it gives up after 3 ports', async (t) => {
  const { scratchDirs } = ownTmp(t);
  const probes = takingPorts(t, Infinity);
  await assert.rejects(startScratch(), /it exited with code 1: \[deck\] .* is held by another program/);
  assert.equal(probes.count, 3);
  assert.deepEqual(scratchDirs(), []);
});
