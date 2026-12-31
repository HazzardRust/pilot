/**
 * The system's own word on a process (stop-dev-servers spec 2): every process here is a child this file started, read
 * and ended by the real readers of the system the suite runs on.
 */

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { pathKey } from '../../hooks/lib/platform.js';
import { endProcesses, listeningPorts, processFacts } from '../process-facts.mjs';

const folder = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'pilot facts ')));
const children = [];
after(async () => {
  for (const child of children) if (child.exitCode === null && child.signalCode === null) await Promise.all([once(child, 'exit'), child.kill('SIGKILL')]);
  fs.rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

/** A listener in `folder`, once it has said its port; its title is set as `next` sets its own, which overwrites its arguments on POSIX. */
async function aListener(env, title, ...args) {
  const { CLAUDECODE: _, ...rest } = process.env;
  const code = `${title ? "process.title = 'a title';" : ''} require('node:net').createServer().listen(0, '127.0.0.1', function () { console.log(this.address().port) })`;
  const child = spawn(process.execPath, ['-e', code, '--', ...args], { cwd: folder, env: { ...rest, ...env }, stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
  children.push(child);
  const [port] = await once(child.stdout, 'data');
  return { child, pid: child.pid, port: Number(port) };
}

test('folder, mark, start and port are read from the system', async () => {
  const marked = await aListener({ CLAUDECODE: '1' }, false);
  const titled = await aListener({ CLAUDECODE: '1' }, true);
  // The mark's text as an argument, inside a value and as another name's value: none of them is the mark.
  const text = await aListener({ NOTE: 'a CLAUDECODE=1 b', LINES: 'a\nCLAUDECODE=1\nb', XCLAUDECODE: '1' }, false, 'CLAUDECODE=1', 'a CLAUDECODE=1 b');
  const other = await aListener({ CLAUDECODE: '0' }, false);
  const refused = process.platform === 'win32' ? 4 : 1; // the system's own process

  const pids = [marked, titled, text, other].map(({ pid }) => pid);
  const facts = processFacts([...pids, refused]);
  assert.deepEqual(pids.map((pid) => facts.get(pid)?.byAgent), [true, true, false, false]);
  for (const pid of pids) assert.equal(pathKey(facts.get(pid).dir), pathKey(folder));
  if (process.getuid?.() !== 0) assert.equal(facts.has(refused), false, 'a process the system will not tell of is absent');

  const starts = pids.map((pid) => facts.get(pid).started);
  assert.ok(starts.every(Number.isSafeInteger));
  assert.deepEqual(starts, [...starts].sort((a, b) => a - b), 'a later start is never smaller');
  assert.deepEqual(pids.map((pid) => processFacts([pid]).get(pid).started), starts, 'one start for one process');

  const ports = listeningPorts();
  for (const { pid, port } of [marked, titled, text, other]) assert.deepEqual(ports.get(pid), [port]);
});

test('a process is ended only as itself', async () => {
  const { child, pid } = await aListener({}, false);
  const { started } = processFacts([pid]).get(pid);

  assert.deepEqual([...endProcesses([{ pid, started: started - 1 }])], [[pid, 'gone']]);
  assert.deepEqual([...endProcesses([{ pid, started: started + 1 }])], [[pid, 'gone']]);
  assert.equal(processFacts([pid]).get(pid)?.started, started, 'another start ends nothing');

  const gone = once(child, 'exit');
  assert.deepEqual([...endProcesses([{ pid, started }])], [[pid, 'ended']]);
  await gone;
  assert.deepEqual([...endProcesses([{ pid, started }])], [[pid, 'gone']]);
  assert.equal(processFacts([pid]).size, 0);
});

test('a child the system is already ending with its parent is no failure', async () => {
  // Windows ends a node's children with it, and refuses a second stop of each while it goes.
  const child = "setTimeout(() => process.exit(), 60000)";
  const code = `const { spawn } = require('node:child_process'); console.log([1, 2, 3, 4, 5, 6].map(() => spawn(process.execPath, ['-e', ${JSON.stringify(child)}], { stdio: 'ignore', windowsHide: true }).pid).join()); setInterval(() => {}, 1000)`;
  const parent = spawn(process.execPath, ['-e', code], { cwd: folder, stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
  children.push(parent);
  const [said] = await once(parent.stdout, 'data');
  const pids = [parent.pid, ...String(said).trim().split(',').map(Number)];
  const facts = processFacts(pids);
  const how = endProcesses(pids.map((pid) => ({ pid, started: facts.get(pid).started })));
  assert.equal(how.get(parent.pid), 'ended');
  assert.deepEqual(pids.map((pid) => how.get(pid)).filter((said) => !['ended', 'gone'].includes(said)), []);
});
