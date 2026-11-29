/**
 * `pilot wait` under a parent (idle-listen S6, spec 2, 5): stopping a background wait ends its shell, not the node
 * under it, and the session lives on, so the `CLAUDE_PID` leash never fires. `main` also holds a leash on the pid it
 * was started by: when that exits, the parked request is hung up, so the deck holds no wait for a dead shell and takes
 * no reply for it, and the wait says `NO PARENT: <pid> has exited` and exits 0. The deck is a daemon on an ephemeral
 * port, never 4321.
 */
import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

import { deckOnAPort } from '../testUtils.mjs';

const { forgetAgents } = await import('../agents.mjs');
const { postItem } = await import('../store.mjs');
const { waiterCount } = await import('../server.mjs');
const { main, listeningRepo } = await import('../wait.mjs');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** What `main` writes to stdout, captured as text; anything else (the runner's own frames) passes through. */
function stdoutOf(t) {
  const said = [];
  const original = process.stdout.write;
  process.stdout.write = function write(chunk, ...rest) {
    if (typeof chunk === 'string') {
      said.push(chunk);
      return true;
    }
    return original.call(this, chunk, ...rest);
  };
  t.after(() => { process.stdout.write = original; });
  return said;
}

/** A process standing in for the shell a wait runs under, killed in teardown if the test did not. */
async function sleeper(t) {
  const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 120000)'], { stdio: 'ignore', windowsHide: true });
  t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill(); });
  await new Promise((resolve) => child.once('spawn', resolve));
  return child;
}

async function liveDeck(t) {
  const base = await deckOnAPort(t);
  process.env.PILOT_DECK_PORT = new URL(base).port;
  forgetAgents();
  t.after(() => forgetAgents());
  return base;
}

async function parked() {
  for (let i = 0; i < 400 && waiterCount() < 1; i += 1) await sleep(5);
  assert.equal(waiterCount(), 1, 'the wait is parked');
}

const HERE = listeningRepo(process.cwd());

test('a wait whose parent exits hangs up', async (t) => {
  await liveDeck(t);
  // An open thread, so the deck knows the repository and the wait parks on it.
  postItem({ kind: 'question', title: 'A question from the deck', body: 'A or B', repo: HERE, author: '' });
  const said = stdoutOf(t);
  const shell = await sleeper(t);

  // The session lives on (this process); only the parent goes.
  const waiting = main(['--timeout', '1'], { env: { CLAUDE_PID: String(process.pid) }, parent: shell.pid });
  await parked();
  shell.kill();
  await new Promise((resolve) => shell.once('exit', resolve));
  const killedAt = Date.now();

  const outcome = await Promise.race([waiting, sleep(12000).then(() => 'still waiting')]);
  assert.equal(outcome, 0, 'the wait ends on its own once its parent is gone');
  assert.ok(Date.now() - killedAt <= 10000, 'within 10 s of the kill');
  // The deck drops the waiter when it sees the socket close, a moment after the client hangs up.
  for (let i = 0; i < 400 && waiterCount() > 0; i += 1) await sleep(5);
  assert.equal(waiterCount(), 0, 'the deck holds no wait for it');
  assert.ok(said.join('').includes(`NO PARENT: ${shell.pid} has exited\n`), said.join(''));
});
