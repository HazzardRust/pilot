/**
 * usage-limit-wait S1 (spec 8, 9): what the deck starts is started by a helper thread, and is heard as a child of
 * `node:child_process` is, also once that thread is gone. Every program here is a real `node`.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import threads from 'node:worker_threads';

// The helper threads the starter makes, so a test can end one as a crash would.
const helpers = [];
const RealWorker = threads.Worker;
threads.Worker = class extends RealWorker {
  constructor(...args) {
    super(...args);
    helpers.push(this);
  }
};
syncBuiltinESMExports();
const { startProgram } = await import('../starter.mjs');

const node = (code, options, input) => startProgram(process.execPath, ['-e', code], { windowsHide: true, ...options }, input);
const isAlive = (pid) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};
const until = async (holds, what) => {
  for (const end = Date.now() + 20_000; !holds(); await new Promise((resolve) => setTimeout(resolve, 50))) assert.ok(Date.now() < end, what);
};
const tempDir = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-starter-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  return dir;
};

test('a program is heard from its pid to its close', async () => {
  const program = node(`process.stdin.on('data', (said) => { process.stdout.write('out ' + said); process.stderr.write('err'); }).on('end', () => { process.exitCode = 7; })`, {}, 'the brief');
  assert.equal(program.pid, undefined, 'no pid before the start is answered');
  const said = { stdout: '', stderr: '' };
  for (const name of ['stdout', 'stderr']) program[name].on('data', (chunk) => { said[name] += chunk; });
  const order = [];
  for (const event of ['spawn', 'exit', 'close']) program.on(event, () => order.push(event));

  await once(program, 'spawn');
  assert.ok(Number.isInteger(program.pid) && program.pid !== process.pid);
  assert.deepEqual(await once(program, 'close'), [7, null]);
  assert.deepEqual(said, { stdout: 'out the brief', stderr: 'err' });
  assert.deepEqual(order, ['spawn', 'exit', 'close']);
  assert.equal(program.kill(), false, 'and its pid, maybe another program\'s by now, is not signalled');
});

test('a program that is missing says so, and its files are closed', async (t) => {
  const fd = fs.openSync(path.join(tempDir(t), 'out'), 'w');
  const { ino } = fs.fstatSync(fd, { bigint: true });
  const program = startProgram(path.join(os.tmpdir(), 'no-such-program'), [], { stdio: ['ignore', fd, fd] });
  const [error] = await once(program, 'error');
  assert.equal(error.code, 'ENOENT');
  assert.match(error.message, /no-such-program/);
  assert.equal(program.pid, undefined);
  // Closed, the number may already be another file's, so the file is what is asked for.
  let held;
  try {
    held = fs.fstatSync(fd, { bigint: true }).ino;
  } catch (err) {
    assert.equal(err.code, 'EBADF');
  }
  assert.notEqual(held, ino);
});

test('a program asked to stop before its pid is known is stopped', async () => {
  const program = node('setInterval(() => {}, 1000)', { stdio: 'ignore' });
  assert.equal(program.kill(), true);
  const [code, signal] = await once(program, 'exit');
  assert.ok(code === 1 || signal === 'SIGTERM', 'Windows ends it with 1, others by the signal');
});

test('a helper thread that dies loses no end, and the next start has a new one', async (t) => {
  const logged = t.mock.method(console, 'error', () => {});
  const dir = tempDir(t);
  const stop = path.join(dir, 'stop');
  const old = node(`setInterval(() => { if (require('node:fs').existsSync(${JSON.stringify(stop)})) process.exit(3); }, 50)`, { stdio: 'ignore' });
  await once(old, 'spawn');
  const ended = once(old, 'exit');

  const asked = node('', { stdio: 'ignore' });
  const failed = once(asked, 'error');
  await helpers.at(-1).terminate();
  assert.match((await failed)[0].message, /helper thread ended/);
  assert.match(String(logged.mock.calls[0].arguments), /helper thread that starts programs ended/);
  assert.ok(isAlive(old.pid), 'what already ran runs on');

  assert.deepEqual(await once(node('process.exit(5)', { stdio: 'ignore' }), 'exit'), [5, null], 'a new start works');
  assert.equal(old.over, false, 'the old one is not taken for ended');
  fs.writeFileSync(stop, '');
  assert.deepEqual(await ended, [null, null], 'and its end is heard, its code unknown');
});

test('a helper thread with nothing left to run ends without a word, and the next start has a new one', async (t) => {
  const logged = t.mock.method(console, 'error', () => {});
  await once(node('', { stdio: 'ignore' }), 'close');
  const idle = helpers.at(-1);
  // Neither the idle thread nor its timer holds a process open, so this one is held here.
  const open = setInterval(() => {}, 1000);
  t.after(() => clearInterval(open));
  await once(idle, 'exit');
  assert.equal(logged.mock.callCount(), 0);
  assert.deepEqual(await once(node('process.exit(6)', { stdio: 'ignore' }), 'close'), [6, null]);
  assert.notEqual(helpers.at(-1), idle);
});

test('a program started detached outlives the process that started it; another ends with it on Windows', async (t) => {
  const dir = tempDir(t);
  const beat = `setTimeout(() => process.exit(), 60000); setInterval(() => {}, 1000)`;
  const parent = `
    import { startProgram } from ${JSON.stringify(new URL('../starter.mjs', import.meta.url).href)};
    const start = (detached) => new Promise((resolve) => {
      const program = startProgram(process.execPath, ['-e', ${JSON.stringify(beat)}], { detached, stdio: 'ignore', windowsHide: true, cwd: ${JSON.stringify(os.tmpdir())} });
      program.on('spawn', () => resolve(program.pid));
    });
    console.log(JSON.stringify([await start(true), await start(false)]));
    process.exit(0);`;
  fs.writeFileSync(path.join(dir, 'deck.mjs'), parent);
  const deck = spawn(process.execPath, ['deck.mjs'], { cwd: dir, windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'] });
  let said = '';
  deck.stdout.on('data', (chunk) => { said += chunk; });
  await once(deck, 'close');
  const [detached, attached] = JSON.parse(said);
  t.after(() => { for (const pid of [detached, attached]) if (isAlive(pid)) process.kill(pid, 'SIGKILL'); });
  if (process.platform === 'win32') await until(() => !isAlive(attached), 'the attached one ends');
  assert.ok(isAlive(detached), 'the detached one runs on');
});
