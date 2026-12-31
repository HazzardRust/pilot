// S5 (deck-never-blocks spec 3): a hold of the main thread over 200 ms leaves one line naming its holder.
import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { Worker } from 'node:worker_threads';

import { held, mark, tick } from '../hold-log.mjs';
import { watch } from '../landing.mjs';
import { offMain } from '../off-main.mjs';
import { runTool } from '../server-tools.mjs';
import { CHANGED_FOR_WAITER, announceChange, changes } from '../server-wait.mjs';
import { startLoopSampler } from '../slow-read.mjs';
import { deckOnAPort, tempDeck } from '../testUtils.mjs';

const SECRET = 'hold-log-test-secret';
/** The sampler's interval: a tick this long after the last one met no hold at all. */
const QUIET_TICK_MS = 20;

/** A hold line: its time, then what the tests compare. */
const HELD = /^\[deck\] \d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z (held .*)$/;

/** The hold lines logged from here on, each without its prefix and time. */
function holdLines(t) {
  const lines = [];
  t.mock.method(console, 'error', (...said) => lines.push(said.join(' ')));
  return () => lines.splice(0).flatMap((line) => HELD.exec(line)?.[1] ?? []);
}

/** The module's clock in the test's hands, one tick just taken. `at` moves it on by `ms`; `tickNow` ticks there. */
function onAGivenClock(t) {
  const lines = holdLines(t);
  let now = performance.now() + 1_000_000; // ahead of any real tick, so no test sees another's time
  t.mock.method(performance, 'now', () => now);
  tick(now);
  lines();
  return { at: (ms) => { now += ms; }, tickNow: () => { tick(now); return lines(); } };
}

test('199 ms is quiet, 201 ms is not', (t) => {
  const { at, tickNow } = onAGivenClock(t);
  for (const [ms, logged] of [[199, []], [200, []], [201, ['held 201 ms by timer:landers, nobody waited']]]) {
    mark('timer:landers');
    at(ms);
    assert.deepEqual(tickNow(), logged);
  }
});

test('three requests in one hold leave one line, the longest', (t) => {
  const { at, tickNow } = onAGivenClock(t);
  mark('GET /');
  at(80);
  mark('POST /reply');
  at(120);
  mark('GET /api/view');
  at(90);
  assert.deepEqual(tickNow(), ['held 120 ms by POST /reply, nobody waited']);
  at(QUIET_TICK_MS);
  assert.deepEqual(tickNow(), [], 'the next tick starts a fresh hold');
});

test('a freeze names who waited', async (t) => {
  const { at, tickNow } = onAGivenClock(t);
  const base = await deckOnAPort(t, { secret: SECRET });
  const ask = async (target) => (await fetch(`${base}${target}`, { redirect: 'manual' })).text();
  const freeze = () => held('timer:landers', () => at(300));

  freeze();
  await ask('/thread/zq-private?zq=1'); // it could only be served once the freeze ended
  await ask('/api/view?screen=zq-private');
  assert.deepEqual(tickNow(), ['held 300 ms by timer:landers, GET /thread/ waited'], 'the first of them, and nothing it asked for');

  freeze();
  assert.deepEqual(tickNow(), ['held 300 ms by timer:landers, nobody waited']);

  await ask('/api/view');
  at(300);
  assert.deepEqual(tickNow(), ['held 300 ms by GET /api/view, nobody waited'], 'a request does not wait on itself');
});

test('work with no mark is unnamed', (t) => {
  const { at, tickNow } = onAGivenClock(t);
  at(QUIET_TICK_MS + 199);
  assert.deepEqual(tickNow(), []);
  mark('GET /'); // a mark lasts until the next tick, so it is not blamed for the hold after it
  at(QUIET_TICK_MS);
  assert.deepEqual(tickNow(), []);
  at(QUIET_TICK_MS + 201);
  assert.deepEqual(tickNow(), ['held 201 ms by unnamed, nobody waited']);
});

test("a landing's settle is not blamed on the request before it", (t) => {
  const { at, tickNow } = onAGivenClock(t);
  const child = Object.assign(new EventEmitter(), { stdout: null, stderr: null });
  const clock = { setTimeout: () => undefined, clearTimeout: () => undefined };
  watch(child, { clock, kill: () => {}, timeoutMs: 1, dir: 'none', done: () => at(300) });
  mark('GET /api/health');
  at(1);
  child.emit('close', 0);
  assert.deepEqual(tickNow(), ['held 300 ms by landing:settle, nobody waited']);
});

test('many short requests are not blamed on the wait before them', (t) => {
  const { at, tickNow } = onAGivenClock(t);
  at(QUIET_TICK_MS - 1); // the loop idles, which holds nothing
  for (let n = 0; n < 30; n += 1) {
    mark('GET /api/health');
    at(8);
  }
  assert.deepEqual(tickNow(), ['held 8 ms by GET /api/health, nobody waited']);
});

test('held gives the charge back, on a throw too', (t) => {
  const { at, tickNow } = onAGivenClock(t);
  mark('POST /move');
  assert.equal(held('change:move', () => { at(10); return 'answer'; }), 'answer');
  at(300);
  assert.deepEqual(tickNow(), ['held 300 ms by POST /move, nobody waited']);
  mark('POST /move');
  assert.throws(() => held('change:move', () => { throw new Error('refused'); }), /refused/);
  at(300);
  assert.deepEqual(tickNow(), ['held 300 ms by POST /move, nobody waited']);
});

test('an unknown path or tool is other', async (t) => {
  const { at, tickNow } = onAGivenClock(t);
  const base = await deckOnAPort(t, { secret: SECRET });
  const heldBy = async (method, target) => {
    tickNow();
    await (await fetch(`${base}${target}`, { method, redirect: 'manual' })).text();
    at(300);
    const lines = tickNow();
    assert.equal(lines.length, 1);
    return /^held 300 ms by (.+), nobody waited$/.exec(lines[0])?.[1];
  };

  for (const [method, target] of [['GET', '/zq-private?zq=1'], ['POST', '/api/zq-private'], ['DELETE', '/api/view'], ['GET', '/API/view']]) {
    assert.equal(await heldBy(method, target), 'other', `${method} ${target}`);
  }
  // What a known route is asked about never shows either.
  assert.equal(await heldBy('GET', '/api/view?screen=zq-private'), 'GET /api/view');
  for (const under of ['/thread/', '/media/', '/ui/']) assert.equal(await heldBy('GET', `${under}zq-private`), `GET ${under}`);

  await assert.rejects(runTool('deck_zq_private', {}));
  at(300);
  assert.deepEqual(tickNow(), ['held 300 ms by other, nobody waited']);
});

// lint: a route added to the table without a name here would log as `other`
test('every route the deck answers has a name', async (t) => {
  const { at, tickNow } = onAGivenClock(t);
  const base = await deckOnAPort(t, { secret: SECRET });
  const source = ['server-routes.mjs', 'media-route.mjs'].map((file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')).join('\n');
  const routes = source.split('\n').filter((line) => /^\s*if \(/.test(line)).flatMap((line) =>
    [...line.matchAll(/pathname === '([^']+)'/g)].map(([, at]) => [/isWrite|'POST'/.test(line) ? 'POST' : 'GET', at]));
  assert.ok(routes.length > 30, `${routes.length} routes read`);
  for (const [method, target] of routes) {
    tickNow();
    await (await fetch(`${base}${target}`, { method, redirect: 'manual' })).text(); // refused unkeyed: no handler runs
    at(300);
    assert.deepEqual(tickNow(), [`held 300 ms by ${method} ${target}, nobody waited`]);
  }
});

test('each dispatch point names its hold', async (t) => {
  const lines = holdLines(t);
  const busy = () => {
    const until = performance.now() + 300;
    while (performance.now() < until) { /* the handler under test */ }
  };
  // The browser opener is what the runs route calls once it has read the body, so this holds after the `end` event.
  const base = await deckOnAPort(t, { open: busy });
  const repo = tempDeck(t);
  startLoopSampler();

  const holds = {
    'POST /api/runs': async () => {
      const response = await fetch(`${base}/api/runs`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ repo, pid: process.pid, session: 'hold-log' }),
      });
      assert.equal(response.status, 200, await response.text());
    },
    'tool:deck_read': () => {
      let read = false;
      const args = { get limit() { if (!read) busy(); read = true; return 1; } };
      return runTool('deck_read', args);
    },
    'timer:landers': () => held('timer:landers', busy),
    'change:reply': () => {
      changes.once(CHANGED_FOR_WAITER, busy);
      announceChange('reply');
    },
    'change:move': () => {
      changes.once(CHANGED_FOR_WAITER, busy);
      announceChange('move');
    },
    'job:oneLine': () => offMain('./one-line.mjs', 'oneLine', 'done').then(busy),
  };
  for (const [name, hold] of Object.entries(holds)) {
    await sleep(60);
    lines();
    await hold();
    await sleep(60);
    await new Promise(setImmediate); // the line is said as the tick's loop pass ends, and this timer may fire in that pass
    const said = lines().filter((line) => line.includes(` by ${name}, `));
    assert.equal(said.length, 1, name);
    assert.ok(Number(/held (\d+) ms/.exec(said[0])[1]) >= 300, said[0]);
  }

  // A page on another thread asks while main is frozen; from a timer it is served before the sampler's tick, from a read after it.
  const page = new Worker(`const { parentPort } = require('node:worker_threads');
    parentPort.on('message', (url) => setTimeout(() => fetch(url).then((r) => r.text()), 100));
    parentPort.postMessage('up');`, { eval: true });
  t.after(() => page.terminate());
  await new Promise((up) => page.once('message', up));
  const freezeFrom = { timer: (run) => setTimeout(run, 1), read: (run) => fs.readFile(new URL(import.meta.url), run) };
  for (const [phase, start] of Object.entries(freezeFrom)) {
    await sleep(60);
    lines();
    page.postMessage(`${base}/thread/zq-private`);
    await new Promise((done) => start(() => { held('timer:landers', busy); done(); }));
    await sleep(60);
    await new Promise(setImmediate);
    assert.match(lines().join('\n'), /^held \d+ ms by timer:landers, GET \/thread\/ waited$/, phase);
  }
});
