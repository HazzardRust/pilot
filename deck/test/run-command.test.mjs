/**
 * run-from-deck S2: the press, Stop, the end and what a restart loses, with a stand-in host; then the two routes on a
 * deck of this test's own, with a real command that would leave a file. Nothing touches 4321.
 */
import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

import { ensureSecret } from '../../hooks/lib/deck-secret.js';
import { handsTo, holdsGates } from '../items.mjs';
import { withSessionIdentity } from '../client.mjs';
import { commandsRunning, loseRuns, pressRun, stopRun } from '../run-command.mjs';
import { printOf, runCard } from '../run-post.mjs';
import { addReply, closeItem, listItems, ownerFilter, postItem, repliesSince, storeDir } from '../store.mjs';
import { deckOnAPort, postStored, tempDeck } from '../testUtils.mjs';
import { runTool } from '../server-tools.mjs';
import { readDeck } from '../view/reads.mjs';
import { threadView } from '../view/thread.mjs';

const HERE = import.meta.dirname;
const HOUR = 3_600_000;
const RUN = { command: 'a', program: process.execPath, args: ['-e'], dir: HERE };
const postRun = (run = {}, beside = {}) => postStored({ kind: 'question', title: 'Check', body: 'Why.', run: { ...RUN, ...run }, ...beside });
const read = (id) => listItems().find((item) => item.id === id);
const endedLines = (id) => read(id).replies.filter((reply) => reply.event === 'command-ended');

/** Waits for the real commands of this test to end. */
async function untilEnded() {
  for (const until = Date.now() + 30_000; commandsRunning() > 0 && Date.now() < until; ) await new Promise((resolve) => setTimeout(resolve, 50));
}

/** A host that starts nothing: the test says when it is ready, how it ends and how Stop goes. */
function aHost(confirmed = true) {
  const seen = { starts: [] };
  seen.host = (spec, on) => {
    seen.starts.push(spec);
    Object.assign(seen, on);
    return { stop: async () => (seen.atStop?.(), { confirmed }) };
  };
  return seen;
}

test('one press, one start', (t) => {
  tempDeck(t);
  const seen = aHost();
  const item = postRun({ command: 'é "$x"\n%OS%' });
  const press = (one = item, print = printOf(one.run), more = {}) => pressRun(one.id, print, { host: seen.host, ...more });
  assert.throws(() => press(item, 'wrong'), /not the one you were shown/);
  assert.throws(() => press(item, printOf({ ...item.run, command: 'b' })), /not the one you were shown/);
  assert.throws(() => press(item, undefined, { now: () => Date.parse(item.postedAt) + 24 * HOUR }), /over 24 hours/);
  assert.equal(seen.starts.length, 0);

  press(item, undefined, { now: () => Date.parse(item.postedAt) + 24 * HOUR - 1 });
  assert.throws(() => press(), /runs once/);
  assert.equal(seen.starts.length, 1);
  const { text, program, args, dir } = seen.starts[0];
  assert.deepEqual({ command: text, program, args, dir }, item.run, 'the stored values, untouched');
  seen.ended({ code: 0, output: '' });
  assert.throws(() => press(), /runs once/);

  const closed = postRun({}, { resolvedAt: new Date().toISOString() });
  assert.throws(() => press(closed), /closed/);
  for (const [gone, why] of [[{ dir: path.join(HERE, 'gone') }, /folder is gone/], [{ program: path.join(HERE, 'gone.exe') }, /program is no longer there/]]) {
    const { id } = press(postRun(gone));
    const card = runCard(read(id), Date.now());
    assert.equal(card.state, 'not-started');
    assert.match(card.notes.join('\n'), why);
    assert.match(endedLines(id)[0].text, why);
  }
  assert.equal(seen.starts.length, 1);
});

test('a credential reaches neither page nor store', (t) => {
  tempDeck(t);
  const token = `ghp_${'a1'.repeat(18)}`;
  const own = ensureSecret(storeDir());
  const outputs = [
    [`one ${token} two`, token, /a GitHub token/],
    [`ghp_\u001b[31m${token.slice(4)}`, token.slice(4), /a GitHub token/],
    [`${token}${' '.repeat(1_990)}`, token.slice(-10), /a GitHub token/],
    [`key ${own.slice(0, 9)}\r\n${own.slice(9)}`, own.slice(9), /the deck's own key/],
  ];
  for (const [output, planted, kind] of outputs) {
    const seen = aHost();
    const { id, run } = postRun();
    pressRun(id, printOf(run), { host: seen.host });
    seen.ready();
    seen.ended({ code: 0, output });
    assert.equal(JSON.stringify(read(id)).includes(planted), false, String(kind));
    const card = runCard(read(id), Date.now());
    assert.equal('output' in card, false);
    assert.match(card.notes.join('\n'), kind);
    assert.match(endedLines(id)[0].text, kind);
  }
});

test('a key printed in two parts by a real program is withheld', async (t) => {
  tempDeck(t);
  const [first, rest] = ['ghp_a1a1a1', 'b2'.repeat(15)];
  const { id, run } = postRun({ command: `process.stdout.write('${first}'); setTimeout(() => process.stdout.write('${rest}\\n'), 700)` });
  pressRun(id, printOf(run));
  await untilEnded();
  const { ran } = read(id);
  assert.deepEqual([ran.state, ran.withheld, ran.output], ['finished', 'a GitHub token', undefined]);
  assert.equal(JSON.stringify([ran, endedLines(id)]).includes(rest), false);
});

test('the owner hears the result once', (t) => {
  tempDeck(t);
  const seen = aHost();
  const { id, run } = postRun({}, { owner: 'architect', author: 'architect' });
  pressRun(id, printOf(run), { host: seen.host });
  assert.equal(commandsRunning(), 1);
  seen.ready();
  assert.equal(runCard(read(id), Date.now()).state, 'running');
  assert.equal(repliesSince(0).replies.length, 0, 'the press wakes nobody');
  seen.ended({ code: 3, output: `${'x'.repeat(3_000)}\r\nlast\r\n\r\n` });
  assert.equal(commandsRunning(), 0);
  const { replies } = repliesSince(0);
  assert.equal(replies.length, 1);
  for (const kind of ['architect', 'pilot']) assert.equal(handsTo(replies[0], kind), true);
  assert.deepEqual(['architect', 'pilot', 'qa'].filter((kind) => ownerFilter(kind)(replies[0])), ['architect'], "the owner's wait, no other's");
  assert.match(replies[0].text, /^Failed .*exit code 3[^]*last\n```$/);
  const card = runCard(read(id), Date.now());
  assert.deepEqual([card.state, card.code, card.output.length, card.output.slice(-5)], ['failed', 3, 2_000, '\nlast']);
});

test('output with a thread id in it is drawn once', (t) => {
  tempDeck(t);
  const seen = aHost();
  const other = postRun();
  const { id, run } = postRun();
  pressRun(id, printOf(run), { host: seen.host });
  seen.ended({ code: 0, output: `see ${other.id} here` });
  const view = threadView(readDeck(), { id, all: false });
  assert.match(view.messages.at(-1).text, /exit code 0\./);
  assert.doesNotMatch(view.messages.at(-1).text, /see .* here|```/);
  assert.equal(view.run.output, `see ${other.id} here`);
  assert.match(endedLines(id)[0].text, /see itm_.* here/, 'the agent still reads it');
});

test('stopped is said only once it is confirmed', async (t) => {
  tempDeck(t);
  const start = (seen) => {
    const { id, run } = postRun();
    pressRun(id, printOf(run), { host: seen.host });
    seen.ready();
    return id;
  };
  const state = (id) => runCard(read(id), Date.now()).state;

  const sure = aHost();
  const a = start(sure);
  sure.atStop = () => sure.ended({ code: null, output: 'half' });
  const stop = stopRun(a);
  assert.deepEqual([state(a), runCard(read(a), Date.now()).canStop], ['running', false]);
  await stop;
  assert.deepEqual([state(a), read(a).ran.output, endedLines(a).length], ['stopped', 'half', 1]);
  assert.throws(() => stopRun(a), /no command is running/);

  for (const [code, how] of [[0, 'finished'], [3, 'failed']]) {
    const late = aHost();
    const id = start(late);
    late.atStop = () => late.ended({ code, output: '' });
    await stopRun(id);
    assert.deepEqual([state(id), read(id).ran.code, endedLines(id).length], [how, code, 1], 'it ended by itself as Stop was pressed');
  }

  const unsure = aHost(false);
  const b = start(unsure);
  await stopRun(b);
  assert.deepEqual([state(b), commandsRunning()], ['unconfirmed', 0]);
  unsure.ended({ code: 0, output: 'late' });
  assert.deepEqual([state(b), endedLines(b).length], ['finished', 1], 'the card is corrected, the agent told once');

  const blind = aHost(false);
  const f = start(blind);
  blind.atStop = () => blind.ended({ code: null, output: 'half' });
  await stopRun(f);
  assert.deepEqual([state(f), read(f).ran.output, endedLines(f).length], ['unconfirmed', 'half', 1], 'an end no one saw is no proof');

  const slow = aHost(false);
  const g = start(slow);
  await stopRun(g);
  slow.ended({ code: null, output: '' });
  assert.deepEqual([state(g), endedLines(g).length], ['unconfirmed', 1], 'nor is one heard after the wait');

  const early = aHost();
  const c = start(early);
  early.atStop = () => early.ended({ notStarted: 'it was stopped before it started' });
  await stopRun(c);
  assert.equal(state(c), 'stopped');

  const killed = aHost();
  const d = start(killed);
  killed.ended({ code: null, output: '' });
  assert.equal(state(d), 'failed', 'an end the deck did not ask for');

  const e = postRun();
  pressRun(e.id, printOf(e.run), { host: () => { throw new Error('no pipe'); } });
  assert.deepEqual([state(e.id), commandsRunning()], ['not-started', 0]);
});

test('the deck stays up', async (t) => {
  let exits = 0;
  const base = await deckOnAPort(t, { exit: () => (exits += 1) });
  const seen = aHost();
  const { id, run } = postRun();
  pressRun(id, printOf(run), { host: seen.host });
  assert.equal(commandsRunning(), 1);
  const ask = async () => {
    const response = await fetch(`${base}/api/exit`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"version":"99.0.0"}' });
    await response.text();
    return response.status;
  };
  assert.equal(await ask(), 409);
  seen.ended({ code: 0, output: '' });
  assert.equal(exits, 0);
  assert.equal(await ask(), 202);
});

test('a restart never reruns', (t) => {
  tempDeck(t);
  const at = new Date().toISOString();
  const lost = ['starting', 'running'].map((state) => postRun({}, { ran: { state, pressedAt: at } }));
  const done = postRun({}, { ran: { state: 'finished', code: 0, pressedAt: at } });
  const seen = aHost();
  const live = postRun();
  pressRun(live.id, printOf(live.run), { host: seen.host });
  assert.deepEqual(loseRuns(), lost.map(({ id }) => id));
  for (const { id, run } of lost) {
    assert.equal(runCard(read(id), Date.now()).state, 'unknown');
    assert.throws(() => pressRun(id, printOf(run), { host: seen.host }), /runs once/);
  }
  assert.equal(read(done.id).ran.state, 'finished');
  assert.equal(seen.starts.length, 1);
  seen.ended({ code: 0, output: '' });
});

test("an agent's post reaches the deck with its run", async (t) => {
  tempDeck(t);
  const run = { command: 'node -v', program: process.execPath, dir: HERE };
  await runTool('deck_post', withSessionIdentity('deck_post', { kind: 'question', title: 'Check', body: 'Why.', run }));
  assert.deepEqual(listItems()[0].run, { ...run, args: [] });
});

test('a Run card holds no gate, and no post slips a run past the checks', (t) => {
  tempDeck(t);
  const item = postItem({ kind: 'question', title: 'Check', body: 'Why.', author: 'pilot:pilot-qa', run: { command: 'node -v', program: process.execPath, dir: HERE } });
  assert.equal(holdsGates(item), false);
  assert.equal(holdsGates({ ...item, run: undefined }), true);
  assert.equal(runCard(item, Date.now()).by, 'qa');
  assert.throws(() => postItem({ kind: 'question', title: 'Check', body: 'Why.', run: { command: 'a', program: 'no-such-program-here', dir: HERE } }), /no program named/);
  assert.throws(() => postItem({ kind: 'report', title: 'Check', body: 'Why.', run: RUN }), /only a question/);
});

const SECRET = 'a-secret-of-this-test';

test('only the page can press', async (t) => {
  const base = await deckOnAPort(t, { secret: SECRET });
  const file = path.join(storeDir(), 'ran.txt');
  const post = (extra = {}) => postRun({ command: `require('fs').writeFileSync(${JSON.stringify(file)}, 'x')`, dir: storeDir(), ...extra });
  const ask = (route, fields, headers) =>
    fetch(`${base}${route}`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers }, body: new URLSearchParams(fields) });
  const page = { origin: base, authorization: `Bearer ${SECRET}` };
  const framed = (response) => assert.deepEqual([response.headers.get('x-frame-options'), response.headers.get('content-security-policy')], ['DENY', "frame-ancestors 'none'"]);

  const item = post();
  const fields = { id: item.id, print: printOf(item.run) };
  const refused = { 'no key': { origin: base }, 'a wrong key': { ...page, authorization: 'Bearer wrong' }, 'another Origin': { ...page, origin: 'http://evil.example' }, 'no Origin': { authorization: page.authorization } };
  for (const route of ['/run', '/run/stop']) {
    for (const [who, headers] of Object.entries(refused)) {
      const response = await ask(route, fields, headers);
      assert.equal(response.status, who.endsWith('key') ? 401 : 403, `${route} with ${who}`);
      framed(response);
    }
  }
  for (const route of ['/', `/thread/${item.id}`]) framed(await fetch(`${base}${route}`, { headers: page }));

  await ask('/reply', { id: item.id, text: 'Run' }, page);
  await ask('/close', { id: item.id }, page);
  await ask('/dismiss-item', { id: post().id }, page);
  closeItem(post().id);
  addReply(post().id, 'Run');
  const tooled = post();
  await runTool('deck_reply', { id: tooled.id, text: 'Run' });
  await runTool('deck_resolve', { id: tooled.id, resolution: 'Run' });
  assert.deepEqual([commandsRunning(), listItems().filter((each) => each.ran).length, fs.existsSync(file)], [0, 0, false]);

  // `fetch` sets `sec-fetch-mode` itself, so a browser's press is posted by hand.
  const navigate = (route, fields) =>
    new Promise((resolve, reject) => {
      http.request(`${base}${route}`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'sec-fetch-mode': 'navigate', ...page } }, resolve)
        .on('error', reject)
        .end(String(new URLSearchParams(fields)));
    });

  const good = post();
  const pressed = { id: good.id, print: printOf(good.run) };
  // Rune shows a 400's body to the user as the reason, so it is one plain sentence.
  for (const [route, says] of [['/run', /^this card is not the one you were shown[^<{]*\n$/], ['/run/stop', /^no command is running on this card\n$/]]) {
    const response = await ask(route, { ...pressed, print: 'x' }, page);
    assert.deepEqual([response.status, response.headers.get('content-type')], [400, 'text/plain; charset=utf-8']);
    assert.match(await response.text(), says);
    const navigated = await navigate(route, { ...pressed, print: 'x' });
    assert.equal(navigated.statusCode, 303);
    assert.match(navigated.headers.location, new RegExp(`^/thread/${good.id}\\?refused=[^#]+#reply$`));
  }
  assert.deepEqual([commandsRunning(), read(good.id).ran], [0, undefined]);
  const both = await Promise.all([ask('/run', pressed, page), ask('/run', pressed, page)]);
  assert.deepEqual(both.map(({ status }) => status).sort(), [303, 400]);
  await untilEnded();
  assert.equal(read(good.id).ran.state, 'finished', JSON.stringify(read(good.id).ran));
  assert.equal(endedLines(good.id).length, 1);
  assert.equal(fs.existsSync(file), true, 'the same command does leave the file when the page presses');
});
