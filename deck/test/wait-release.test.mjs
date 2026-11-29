/**
 * A stopped wait lets go of its parked request (idle-listen S6, spec 2, 5; rebuilt after QA). On Windows a background
 * `pilot wait` stopped by TaskStop orphans its node, so no leash on a parent can see the stop. The PostToolUse hook on
 * TaskStop posts `POST /api/release-wait {repo}`, and the deck answers that repository's parked pilot waits
 * `{ stopped: true, replies: [] }` through the same abort a client hang-up uses: the wait says
 * `STOPPED: released by TaskStop` and exits 0. A reply is never dropped by a release: the find-and-take pass is
 * synchronous, so a release lands either before it (nothing taken, the reply left for the next wait) or after it (the
 * answer carries the reply). The deck is a daemon on an ephemeral port, never 4321.
 */
import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';

import { deckOnAPort } from '../testUtils.mjs';

const { forgetAgents, holdsWait } = await import('../agents.mjs');
const { addReply, listItems, postItem } = await import('../store.mjs');
const { waiterCount } = await import('../server.mjs');
const { announceChange } = await import('../server-wait.mjs');
const tools = await import('../server-tools.mjs');
const { runTool } = tools;
const releaseWaits = (body) => tools.releaseWaits(body);
const { wait, listeningRepo } = await import('../wait.mjs');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const HERE = listeningRepo(process.cwd());
// The one PostToolUse process, which runs the release lane among the others.
const HOOK = path.resolve('hooks', 'post-tool.js');

async function liveDeck(t, options) {
  const base = await deckOnAPort(t, options);
  process.env.PILOT_DECK_PORT = new URL(base).port;
  forgetAgents();
  t.after(() => forgetAgents());
  return base;
}

async function parked(count = 1) {
  for (let i = 0; i < 400 && waiterCount() < count; i += 1) await sleep(5);
  assert.equal(waiterCount(), count, 'the wait is parked');
}

/** The hook as the harness runs it after a TaskStop: the payload on stdin; answers its exit code and stdout. */
function runHook(payload, env = process.env) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [HOOK], { cwd: HERE, env, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    let out = '';
    child.stdout.on('data', (chunk) => { out += chunk; });
    child.on('close', (code) => resolve({ code, out }));
    child.stdin.end(typeof payload === 'string' ? payload : JSON.stringify(payload));
  });
}

const stopped = (command) => ({
  // The live payload's id fields are left out: the lane reads only `tool_name` and `tool_response.command`.
  hook_event_name: 'PostToolUse', tool_name: 'TaskStop', cwd: HERE, tool_input: {},
  tool_response: { command },
});

const question = () => postItem({ kind: 'question', title: 'A question from the deck', body: 'A or B', repo: HERE, author: '' });
const hookEnv = () => {
  const env = { ...process.env };
  delete env.CLAUDE_PROJECT_DIR;
  return env;
};

test('the release answers the parked pilot wait', async (t) => {
  await liveDeck(t);
  question();
  const said = [];
  const waiting = wait({ repo: HERE, timeoutMinutes: 1, say: (line) => said.push(line), warn: () => {} });
  await parked();
  assert.ok(holdsWait(HERE, 'pilot'), 'listening while parked');

  const hook = await runHook(stopped('pilot wait --timeout 30'), hookEnv());
  assert.deepEqual(hook, { code: 0, out: '' }, 'the hook exits 0 and says nothing');

  const outcome = await Promise.race([waiting, sleep(5000).then(() => 'still waiting')]);
  assert.equal(outcome, 0, 'the released wait exits 0');
  assert.equal(said.at(-1), 'STOPPED: released by TaskStop\n');
  assert.ok(!said.some((line) => line.startsWith('REPLY') || line.startsWith('LET GO')), 'never a reply, never LET GO');
  for (let i = 0; i < 400 && waiterCount() > 0; i += 1) await sleep(5);
  assert.equal(waiterCount(), 0, 'the deck holds no wait for it');
  assert.ok(!holdsWait(HERE, 'pilot'), 'listening reads false');
});

test('a crew\'s wait, another repository and a command that is no wait release nothing', async (t) => {
  await liveDeck(t);
  const asked = question();
  const parkedTool = runTool('deck_wait', { repo: HERE, author: 'pilot', untaken: true, timeout: 60000 });
  await parked();

  for (const command of ['pilot wait --as qa --item x', 'sleep 60', 'echo pilot waiting']) {
    assert.equal((await runHook(stopped(command), hookEnv())).code, 0);
  }
  assert.deepEqual(releaseWaits({ repo: path.join(HERE, 'elsewhere-not-a-repo') }), { released: 0 });
  await sleep(50);
  assert.equal(waiterCount(), 1, 'still parked');

  addReply(asked.id, 'B');
  announceChange();
  const answer = JSON.parse((await parkedTool).content[0].text);
  assert.equal(answer.replies.length, 1);
});

test('the hook fails open: the deck down, a payload it cannot read', async (t) => {
  await liveDeck(t);
  const down = { ...hookEnv(), PILOT_DECK_PORT: '1' };
  const started = Date.now();
  assert.deepEqual(await runHook(stopped('pilot wait'), down), { code: 0, out: '' });
  assert.ok(Date.now() - started < 4000, 'a dead deck does not hold the hook');
  for (const payload of ['not json', '{}', JSON.stringify({ tool_name: 'TaskStop', tool_response: {} })]) {
    assert.deepEqual(await runHook(payload, hookEnv()), { code: 0, out: '' });
  }
});

test('the release route wants the bearer', async (t) => {
  const base = await liveDeck(t, { secret: 'a'.repeat(43) });
  const post = (headers) => fetch(`${base}/api/release-wait`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ repo: HERE }),
  });
  assert.equal((await post({})).status, 401);
  const ok = await post({ authorization: `Bearer ${'a'.repeat(43)}` });
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { released: 0 });
});

test('a reply in flight is never dropped by a release', async (t) => {
  await liveDeck(t);
  const asked = question();

  // Before the take: the reply is stored but the wait has not woken; the release answers stopped with nothing taken.
  const first = runTool('deck_wait', { repo: HERE, author: 'pilot', untaken: true, timeout: 60000 });
  await parked();
  addReply(asked.id, 'A');
  releaseWaits({ repo: HERE });
  const early = JSON.parse((await first).content[0].text);
  assert.deepEqual([early.stopped, early.replies], [true, []]);
  const left = listItems().find((item) => item.id === asked.id).replies.at(-1);
  assert.equal(left.deliveredAt, undefined, 'the reply is left untaken');
  const next = JSON.parse((await runTool('deck_wait', { repo: HERE, author: 'pilot', untaken: true, timeout: 1000 })).content[0].text);
  assert.deepEqual(next.replies.map((reply) => reply.text), ['A'], 'the next wait takes it');

  // After the take: the same pass that marked it settled the wait, so the answer carries it.
  const second = runTool('deck_wait', { repo: HERE, author: 'pilot', untaken: true, timeout: 60000 });
  await parked();
  addReply(asked.id, 'B');
  announceChange();
  releaseWaits({ repo: HERE });
  const late = JSON.parse((await second).content[0].text);
  assert.equal(late.stopped, undefined);
  assert.deepEqual(late.replies.map((reply) => reply.text), ['B'], 'the taken reply is answered, not dropped');
});
