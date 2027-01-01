/**
 * handoff-mod S1: the look, `deck/run-look.mjs`, is the one decision behind the mod's clear and submit.
 *
 * Only the session that posted the hand-off is cleared (A6), by its posted stamp; the clear is claimed once by
 * the `wx` file `clear-typed-<id>` (L2); and the prompt is answered only once the lane has marked the fresh
 * session (L3). Every home is a scratch directory and the one deck is a stub on a port the system hands out:
 * a claim in the real home would silence the user's own next clear.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

import './no-open.mjs';
import { laneMarked, markIdleHandoff, sessionPid } from '../run-claim.mjs';
import { look, main } from '../run-look.mjs';
import { isAuthorized } from '../server-wait.mjs';
import { listeningRepo } from '../wait.mjs';
import { bearer, ensureSecret, readSecret } from '../../hooks/lib/deck-secret.js';
import { step, traceFile } from '../../hooks/lib/wrapper-log.js';
import { failedReason, timeline, traceRows } from '../trace.mjs';
import { boundary, call, SESSION, writeSession } from './lib/session-rows.mjs';

const OURS = path.join(os.tmpdir(), 'pilot-look-repo');
const PID = 4242;

/** A home of this test's own, with the deck secret a deck that has run once leaves. */
function scratchHome(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-look-'));
  const before = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, PILOT_DECK_PORT: process.env.PILOT_DECK_PORT, CLAUDE_PID: process.env.CLAUDE_PID };
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  ensureSecret();
  t.after(() => {
    for (const [name, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    fs.rmSync(home, { recursive: true, force: true });
  });
  return path.join(home, '.claude', 'pilot-inbox', 'claims');
}

const handoffItem = () => ({
  id: `itm_${crypto.randomBytes(6).toString('hex')}`,
  kind: 'handoff',
  title: 'Handoff: the run',
  repo: OURS,
  postedAt: new Date().toISOString(),
  replies: [],
});

/** What `pilot handoff` leaves for the session that posted `id`. */
function stampPosted(claims, id, pid = PID) {
  fs.mkdirSync(claims, { recursive: true });
  fs.writeFileSync(path.join(claims, `posted-${pid}.stamp`), id);
}

/**
 * A guarded deck holding `items`, answering as the daemon does: `deck_read` and `deck_reply` on `/api/tool`, the
 * directory's co-pilot on `GET /api/record`, and `POST /api/started`. Every request is kept, in order, in `calls`.
 */
async function deckHolding(t, items, { coPilot = null, released = false, recordStatus = 200, late = null } = {}) {
  const calls = [];
  const send = (response, body) => {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify(body));
  };
  const server = http.createServer((request, response) => {
    if (!isAuthorized(request, readSecret())) {
      response.writeHead(401);
      return response.end();
    }
    let text = '';
    request.on('data', (chunk) => { text += chunk; });
    request.on('end', () => {
      const body = text ? JSON.parse(text) : null;
      const route = request.url.split('?')[0];
      calls.push({ method: request.method, route, name: body?.name, args: body?.arguments ?? body });
      if (request.method === 'POST' && route === '/api/tool' && body?.name === 'deck_read') {
        return send(response, { content: [{ type: 'text', text: JSON.stringify({ items }) }] });
      }
      if (request.method === 'POST' && route === '/api/tool' && body?.name === 'deck_reply') {
        return send(response, { content: [{ type: 'text', text: 'replied' }] });
      }
      if (request.method === 'GET' && route === '/api/record') {
        if (recordStatus !== 200) {
          response.writeHead(recordStatus);
          return response.end();
        }
        return send(response, { coPilot });
      }
      if (request.method === 'POST' && route === '/api/started') return send(response, { released });
      response.writeHead(404);
      return response.end();
    });
  });
  if (late) {
    // A deck still starting: a request is refused, as fetch words it, until `late.afterMs`. The server holds its port
    // throughout, since a port freed until then can be taken by another test process.
    const up = performance.now() + late.afterMs;
    const real = globalThis.fetch;
    t.mock.method(globalThis, 'fetch', (...args) =>
      performance.now() < up ? Promise.reject(new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } })) : real(...args));
  }
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }));
  process.env.PILOT_DECK_PORT = String(server.address().port);
  return calls;
}

/** A port nothing listens on: one the system handed out, closed again. */
function deadPort() {
  return new Promise((resolve) => {
    const probe = http.createServer();
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

/** The lines this test's home holds in `wrapper.log`. */
function logLines(claims) {
  try {
    return fs.readFileSync(path.join(claims, '..', '..', 'pilot', 'wrapper.log'), 'utf8').split('\n').filter(Boolean);
  } catch {
    return [];
  }
}

const claimed = (claims, id) => fs.existsSync(path.join(claims, `clear-typed-${id}.claim`));
const MINUTE = 60 * 1000;
const at = (ms) => new Date(ms).toISOString();
const session = { ppid: PID };

/** `main` with its one line caught. */
async function cli(argv) {
  const lines = [];
  const code = await main(argv, { out: (line) => lines.push(line) });
  return { code, lines };
}

test('turn in the session that posted the hand-off answers clear and takes the claim', async (t) => {
  const claims = scratchHome(t);
  const handoff = handoffItem();
  await deckHolding(t, [handoff]);
  stampPosted(claims, handoff.id);

  const first = await look('turn', { repo: OURS }, session);
  assert.deepEqual(first, { act: 'clear', id: handoff.id });
  assert.ok(fs.existsSync(path.join(claims, `clear-typed-${handoff.id}.claim`)), 'the claim is taken');

  const second = await look('turn', { repo: OURS }, session);
  assert.equal(second.act, 'none', 'one hand-off clears once');
});

test('turn in a session that posted nothing clears nothing', async (t) => {
  const claims = scratchHome(t);
  const handoff = handoffItem();
  stampPosted(claims, handoff.id, PID + 1); // another session's post

  const outcome = await look('turn', { repo: OURS }, { ...session, read: async () => [handoff] });

  assert.equal(outcome.act, 'none');
  assert.equal(fs.existsSync(path.join(claims, `clear-typed-${handoff.id}.claim`)), false, 'no claim taken');
});

test("a claude started inside the session that posted is its parent, not the outer CLAUDE_PID it inherits (F15)", async (t) => {
  const claims = scratchHome(t);
  const handoff = handoffItem();
  const outer = PID + 1;
  stampPosted(claims, handoff.id, outer);
  process.env.CLAUDE_PID = String(outer); // inherited from the outer session; scratchHome restores it
  const nested = { read: async () => [handoff], ppid: PID };

  await look('start', { repo: OURS }, nested);
  const outcome = await look('turn', { repo: OURS }, nested);

  assert.equal(outcome.act, 'none', 'the nested session clears nothing');
  assert.equal(fs.existsSync(path.join(claims, `clear-typed-${handoff.id}.claim`)), false, "the outer session's claim is left");
  assert.equal(fs.existsSync(path.join(claims, `mod-${outer}.stamp`)), false, 'the outer session is not said to have reported in');
  assert.ok(fs.existsSync(path.join(claims, `mod-${PID}.stamp`)), 'the nested session reports in as itself');
});

test("cleared with the lane's marker answers the prompt and drops the posted stamp", async (t) => {
  const claims = scratchHome(t);
  const handoff = handoffItem();
  stampPosted(claims, handoff.id);
  fs.writeFileSync(path.join(claims, `handoff-${handoff.id}.claim`), ''); // the SessionStart lane's marker

  const outcome = await look('cleared', { repo: OURS, id: handoff.id }, { ...session, read: async () => [handoff] });

  assert.deepEqual(outcome, { act: 'submit', id: handoff.id, prompt: 'Pick up the hand-off on the deck.' });
  assert.equal(fs.existsSync(path.join(claims, `posted-${PID}.stamp`)), false, 'the posted stamp is gone');
});

test('cleared waits for a lane marker that lands just after the clear', async (t) => {
  const claims = scratchHome(t);
  const handoff = handoffItem();
  stampPosted(claims, handoff.id);
  // Live: `$.command.run` only queues the clear, so the look ran 5 ms before the SessionStart lane marked it.
  const marker = setTimeout(() => fs.writeFileSync(path.join(claims, `handoff-${handoff.id}.claim`), ''), 150);
  t.after(() => clearTimeout(marker));

  const late = await look('cleared', { repo: OURS, id: handoff.id }, { ...session, read: async () => [handoff] });
  assert.equal(late.act, 'submit', 'the marker 150 ms late is waited for');
});

// idle-listen S4 (L1, L4): an idle hand-off's clear lets the session go, waiting for no lane marker.
test('cleared lets go without a marker', async (t) => {
  const claims = scratchHome(t);
  const handoff = handoffItem();
  stampPosted(claims, handoff.id);
  markIdleHandoff(handoff.id); // what `pilot handoff --idle` leaves
  // No lane marker: a look that waited for one would answer `said` after the settle.

  const outcome = await look('cleared', { repo: OURS, id: handoff.id }, { ...session, settleMs: 50, read: async () => [handoff] });

  assert.deepEqual(outcome, { act: 'letgo', id: handoff.id });
  assert.equal(fs.readFileSync(path.join(claims, `posted-${PID}.stamp`), 'utf8'), handoff.id, 'the posted stamp is kept');
  const trace = fs.readFileSync(traceFile(), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
  assert.deepEqual(trace.map((row) => [row.step, row.item]), [['letgo', handoff.id]], 'one letgo row, no cleared or submitted row');
});

// --- S2: the look carries the whole watch -----------------------------------------------------------------

// handoff-mod S4 (L12, L13): the start releases this directory's co-pilot once and asks the deck for nothing else.
test("the look's start releases once", async (t) => {
  const claims = scratchHome(t);
  const calls = await deckHolding(t, [handoffItem()], { released: true });

  const outcome = await look('start', { repo: OURS }, session);

  assert.deepEqual(outcome, { act: 'none', why: 'released' });
  assert.ok(fs.existsSync(path.join(claims, `mod-${PID}.stamp`)), 'the reported-in stamp is written');
  assert.deepEqual(calls, [{ method: 'POST', route: '/api/started', name: undefined, args: { repo: OURS } }], 'one release, no chain (L12)');
});

test('a start with no co-pilot to release, or no deck, still reports in', async (t) => {
  const claims = scratchHome(t);
  const calls = await deckHolding(t, []);
  assert.deepEqual(await look('start', { repo: OURS }, session), { act: 'none', why: 'reported in' });
  assert.equal(calls.length, 1);

  fs.rmSync(path.join(claims, `mod-${PID}.stamp`));
  process.env.PILOT_DECK_PORT = '1'; // nothing listens there
  assert.deepEqual(await look('start', { repo: OURS }, session), { act: 'none', why: 'reported in' });
  assert.ok(fs.existsSync(path.join(claims, `mod-${PID}.stamp`)), 'the stamp is written first, whatever the deck says');
});

// session-start-deck-wait S1: the start races the deck's own start, so a refused release waits for it (spec 2, 5).
test("the look's start waits for a deck that comes up 2 s in, and releases once", async (t) => {
  const claims = scratchHome(t);
  const calls = await deckHolding(t, [], { released: true, late: { afterMs: 2000 } });

  const outcome = await look('start', { repo: OURS }, session);

  assert.deepEqual(outcome, { act: 'none', why: 'released' });
  assert.equal(calls.filter((call) => call.route === '/api/started').length, 1, 'one release received');
  const lines = logLines(claims);
  assert.ok(!lines.some((line) => line.includes('mod: could not release')), lines.join('\n'));
  const waited = lines.filter((line) => / mod: deck answered after \d+ ms$/.test(line));
  assert.equal(waited.length, 1, lines.join('\n'));
  const ms = Number(waited[0].match(/after (\d+) ms$/)[1]);
  assert.ok(ms >= 1900 && ms < 3000, `answered after ${ms} ms`);
});

// session-start-deck-wait S1 (spec 3): no deck at all fails once, with today's line, after the bound.
test('a start with no deck reports in after the bound, with one failure line', async (t) => {
  const claims = scratchHome(t);
  process.env.PILOT_DECK_PORT = String(await deadPort());

  const began = performance.now();
  const outcome = await look('start', { repo: OURS }, session);
  const took = performance.now() - began;

  assert.deepEqual(outcome, { act: 'none', why: 'reported in' });
  assert.ok(took >= 3000 && took < 4000, `took ${Math.round(took)} ms`);
  const lines = logLines(claims);
  assert.equal(lines.filter((line) => line.endsWith(' mod: could not release the co-pilot at start (ECONNREFUSED)')).length, 1, lines.join('\n'));
  assert.ok(!lines.some((line) => line.includes('deck answered after')), lines.join('\n'));
});

// handoff-no-wait S1 (L2): the clear keeps the crew, so a live co-pilot never holds it.
test('a live co-pilot does not hold the clear', async (t) => {
  const claims = scratchHome(t);
  const handoff = handoffItem();
  stampPosted(claims, handoff.id);
  const now = Date.now();
  const calls = await deckHolding(t, [handoff], { coPilot: { ticket: 'itm_c0c0c0c0c0c0', live: true, at: at(now - MINUTE) } });

  const outcome = await look('turn', { repo: OURS }, { ...session, now: () => now });

  assert.deepEqual(outcome, { act: 'clear', id: handoff.id });
  assert.equal(calls.filter((call) => call.route === '/api/hold').length, 0, 'no hold posted');
  assert.ok(claimed(claims, handoff.id), 'the claim is taken');
  assert.ok(calls.filter((call) => call.name === 'deck_read').every((call) => call.args.repo === undefined), 'no read names a repo');
});

// handoff-no-wait (L2): the clear has no regard to the co-pilot, so a failed co-pilot read cannot block it.
test('a failing co-pilot read does not block the clear', async (t) => {
  const claims = scratchHome(t);
  const handoff = handoffItem();
  stampPosted(claims, handoff.id);
  const calls = await deckHolding(t, [handoff], { recordStatus: 500 });
  const now = Date.now();

  const outcome = await look('turn', { repo: OURS }, { ...session, now: () => now });

  assert.deepEqual(outcome, { act: 'clear', id: handoff.id });
  assert.equal(calls.filter((call) => call.route === '/api/record').length, 0, 'the co-pilot is never read');
});

test('a hand-off closed or superseded before the turn ended is not cleared', async (t) => {
  const claims = scratchHome(t);
  const closed = { ...handoffItem(), resolvedAt: new Date().toISOString() };
  stampPosted(claims, closed.id);
  await deckHolding(t, [closed]);

  assert.equal((await look('turn', { repo: OURS }, session)).act, 'none', 'closed');
  assert.equal(claimed(claims, closed.id), false, 'no claim kept for the closed one');

  const ours = handoffItem();
  const newer = handoffItem();
  stampPosted(claims, ours.id);
  const outcome = await look('turn', { repo: OURS }, { ...session, read: async () => [ours, newer] });
  assert.equal(outcome.act, 'none', 'superseded');
  assert.equal(claimed(claims, ours.id) || claimed(claims, newer.id), false, 'no claim kept for either');
});

test('a forged hand-off inside the cooldown clears nothing', async (t) => {
  const claims = scratchHome(t);
  const first = handoffItem();
  const forged = handoffItem();
  const items = [first];
  const deps = (now) => ({ ...session, read: async () => items, now: () => now });
  const clearedAt = Date.now();
  stampPosted(claims, first.id);
  assert.deepEqual(await look('turn', { repo: OURS }, deps(clearedAt)), { act: 'clear', id: first.id });

  items.push(forged); // a fresh id, posted a minute after the clear and stamped as this session's
  stampPosted(claims, forged.id);
  const inside = await look('turn', { repo: OURS }, deps(clearedAt + MINUTE));
  assert.equal(inside.act, 'none', '0 clears inside the cooldown');
  assert.equal(claimed(claims, forged.id), false);

  const after = await look('turn', { repo: OURS }, deps(clearedAt + 5 * MINUTE));
  assert.deepEqual(after, { act: 'clear', id: forged.id }, 'cleared once 5 minutes have passed');
});

test('cleared names no lander with one due: the deck starts it (standing-lander L11)', async (t) => {
  const claims = scratchHome(t);
  const handoff = handoffItem();
  const gate = (id) => ({ id, kind: 'gate2', title: 'Gate 2', repo: OURS, options: ['Sign off'], postedAt: new Date().toISOString(), replies: [{ from: 'user', text: 'Sign off', repliedAt: new Date().toISOString() }] });
  const oldest = gate('itm_0123456789ab');
  stampPosted(claims, handoff.id);
  fs.writeFileSync(path.join(claims, `handoff-${handoff.id}.claim`), '');
  await deckHolding(t, [oldest, gate('itm_ba9876543210'), handoff]);

  const outcome = await look('cleared', { repo: OURS, id: handoff.id }, session);

  assert.equal(outcome.act, 'submit');
  assert.equal(outcome.prompt, 'Pick up the hand-off on the deck.');
  assert.equal(logLines(claims).filter((line) => line.endsWith(`mod: cleared ${handoff.id}`)).length, 1, 'cleared logged once');
});

test('no marker, a refused submit and no turn each say it once', async (t) => {
  const claims = scratchHome(t);
  const [unmarked, refused, idle] = [handoffItem(), handoffItem(), handoffItem()];
  stampPosted(claims, unmarked.id);
  const calls = await deckHolding(t, [unmarked, refused, idle]);
  const replies = (id) => calls.filter((call) => call.name === 'deck_reply' && call.args.id === id);
  const lines = (id) => logLines(claims).filter((line) => line.includes(`mod: not started ${id}`));
  const cases = [
    [unmarked, () => look('cleared', { repo: OURS, id: unmarked.id }, { ...session, settleMs: 50 }), 'no marker'],
    [refused, () => look('unstarted', { repo: OURS, id: refused.id, why: 'refused' }, session), 'refused'],
    [idle, () => look('unstarted', { repo: OURS, id: idle.id, why: 'no turn' }, session), 'no turn'],
  ];

  for (const [handoff, call, why] of cases) {
    assert.deepEqual(await call(), { act: 'said', id: handoff.id, why }, why);
    assert.equal(replies(handoff.id).length, 1, `${why}: one reply on the hand-off`);
    assert.ok(replies(handoff.id)[0].args.text.includes(handoff.id), `${why}: the reply names the hand-off`);
    assert.deepEqual(lines(handoff.id).map((line) => line.slice(line.indexOf(' ') + 1)), [`mod: not started ${handoff.id} (${why})`], `${why}: one log line naming the cause`);

    await call();
    assert.equal(replies(handoff.id).length, 1, `${why}: a second call says nothing more`);
    assert.equal(lines(handoff.id).length, 1, `${why}: and logs nothing more`);
  }
  assert.equal(fs.existsSync(path.join(claims, `posted-${PID}.stamp`)), false, 'the posted stamp is gone after no marker');
  assert.equal(logLines(claims).some((line) => line.includes(`mod: cleared ${unmarked.id}`)), false, 'no marker is not a hand-off taken');
});

test('unstarted takes only a known cause and an item id', async (t) => {
  scratchHome(t);
  process.env.PILOT_DECK_PORT = '1';
  for (const argv of [
    ['unstarted', '--id', 'itm_0bad', '--why', 'no marker'],
    ['unstarted', '--id', 'itm_0bad', '--why', 'x\nmod: cleared itm_0bad'],
    ['unstarted', '--why', 'refused'],
    ['unstarted', '--id', 'itm_0bad'],
    ['turn', '--turn-ended', '0'], // a flag that is gone (QA N5)
  ]) {
    const { code, lines } = await cli(argv);
    assert.equal(code, 2, `${JSON.stringify(argv)} is refused`);
    assert.deepEqual(lines, []);
  }
});

test('an id that is not itm_<hex> is refused before any read', async (t) => {
  const claims = scratchHome(t);
  process.env.PILOT_DECK_PORT = '1'; // a read would be refused loudly, never answered

  for (const argv of [
    ['cleared', '--id', 'itm_../../x'],
    ['cleared', '--id', 'itm_ABC'],
    ['cleared'],
    ['turn', '--id'],
    ['turn', '--bogus', 'x'],
    ['turn', '--repo', OURS], // the look's repository is always its own listening one
    ['turn', 'toString', 'x'], // an inherited key is no flag
    ['end'],
    [],
  ]) {
    const { code, lines } = await cli(argv);
    assert.equal(code, 2, `${JSON.stringify(argv)} is refused`);
    assert.deepEqual(lines, [], 'and prints no line');
  }
  assert.equal(fs.existsSync(claims), false, 'no claim, nothing written');
});

// --- handoff-mod-reasons S1: a hand-off that does not clear leaves a line saying why -----------------------

/** This home's `mod: no clear` lines, the timestamp dropped. */
const noClears = (claims) => logLines(claims).filter((line) => line.includes('mod: no clear ')).map((line) => line.slice(line.indexOf(' ') + 1));

test('each no-clear reason leaves one line', async (t) => {
  const marked = (claims, id) => fs.writeFileSync(path.join(claims, `handoff-${id}.claim`), '');
  const cleared = (claims, id) => fs.writeFileSync(path.join(claims, `clear-typed-${id}.claim`), '');
  const reasons = [
    ['cooldown', /cleared less than 5 minutes ago/, async (claims, ours, deps) => {
      const first = handoffItem();
      stampPosted(claims, first.id);
      assert.equal((await look('turn', { repo: OURS }, deps([first]))).act, 'clear');
      stampPosted(claims, ours.id);
      return deps([ours]);
    }],
    ['closed', /was closed before the turn ended/, async (claims, ours, deps) => deps([{ ...ours, resolvedAt: new Date().toISOString() }])],
    ['superseded', /is superseded/, async (claims, ours, deps) => deps([ours, handoffItem()])],
    ['picked up', /is already picked up/, async (claims, ours, deps) => { marked(claims, ours.id); return deps([ours]); }],
    ['already cleared', /is already cleared/, async (claims, ours, deps) => { cleared(claims, ours.id); return deps([ours]); }],
  ];
  for (const [name, why, arrange] of reasons) {
    await t.test(name, async (st) => {
      const claims = scratchHome(st);
      const ours = handoffItem();
      stampPosted(claims, ours.id);
      const deps = (items) => ({ ...session, read: async () => items });

      const outcome = await look('turn', { repo: OURS }, await arrange(claims, ours, deps));

      assert.equal(outcome.act, 'none');
      const lines = noClears(claims);
      assert.equal(lines.length, 1, `${name}: exactly one line`);
      assert.ok(lines[0].startsWith(`mod: no clear ${PID} (`), lines[0]);
      assert.match(lines[0], why);
      assert.equal(lines[0], `mod: no clear ${PID} (${outcome.why})`, 'the line says what the look answered');
    });
  }
});

// --- handoff-mod-reasons S3: a hand-off clears on a deck that takes 3 s ---------------------------------------

/** A guarded deck that answers `deck_read` with `items` only after `holdMs`. */
async function deckSlow(t, items, holdMs) {
  const holds = new Set();
  const server = http.createServer((request, response) => {
    if (!isAuthorized(request, readSecret())) {
      response.writeHead(401);
      return response.end();
    }
    request.resume();
    const body = JSON.stringify({ content: [{ type: 'text', text: JSON.stringify({ items }) }] });
    holds.add(setTimeout(() => response.end(body), holdMs));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => { holds.forEach(clearTimeout); server.closeAllConnections(); server.close(resolve); }));
  process.env.PILOT_DECK_PORT = String(server.address().port);
}

test('a 3 s deck still clears', async (t) => {
  const claims = scratchHome(t);
  const handoff = { ...handoffItem(), repo: listeningRepo(process.cwd()) }; // `main` looks from its cwd
  stampPosted(claims, handoff.id, process.ppid); // `main` is the session's child, as the mod's look is
  await deckSlow(t, [handoff], 3000);

  const { code, lines } = await cli(['turn']);

  assert.equal(code, 0);
  assert.deepEqual(JSON.parse(lines[0]), { act: 'clear', id: handoff.id });
  assert.ok(claimed(claims, handoff.id), 'the claim is taken');
});

test('other looks keep 1.5 s', async (t) => {
  const claims = scratchHome(t);
  const handoff = handoffItem();
  stampPosted(claims, handoff.id);
  fs.writeFileSync(path.join(claims, `handoff-${handoff.id}.claim`), ''); // the lane has marked it
  // A due lander, named in the prompt had the read answered in time.
  const lander = { id: 'itm_0123456789ab', kind: 'gate2', title: 'Gate 2', repo: OURS, options: ['Sign off'], postedAt: new Date().toISOString(), replies: [{ from: 'user', text: 'Sign off', repliedAt: new Date().toISOString() }] };
  await deckSlow(t, [handoff, lander], 3000);

  const started = Date.now();
  const outcome = await look('cleared', { repo: OURS, id: handoff.id }, { ppid: PID, settleMs: 0 });

  assert.ok(Date.now() - started < 2000, `${Date.now() - started} ms`);
  assert.deepEqual(outcome, { act: 'submit', id: handoff.id, prompt: 'Pick up the hand-off on the deck.' });
});

test('a 6 s deck still says why', async (t) => {
  const claims = scratchHome(t);
  stampPosted(claims, handoffItem().id);
  await deckSlow(t, [], 6000); // past the turn read's deadline

  const outcome = await look('turn', { repo: OURS }, session);

  assert.equal(outcome.act, 'none');
  const logged = noClears(claims);
  assert.equal(logged.length, 1, logged.join('\n'));
  const [, pid, name, ms] = logged[0].match(/^mod: no clear (\d+) \(the deck did not answer: (\S+) after (\d+) ms\)$/) ?? [];
  assert.equal(Number(pid), PID, logged[0]);
  assert.equal(name, 'TimeoutError', "the abort's name, never DOMException's legacy numeric code");
  assert.ok(Number(ms) >= 5000, `${ms} ms`);
});

test('the logged wait is never under the timeout it reports, whatever the wall clock reads', async (t) => {
  const claims = scratchHome(t);
  stampPosted(claims, handoffItem().id);
  const wall = [1_000_000, 1_000_000, 1_004_999]; // the wall clock reads the 5000 ms as 4999
  const ticks = [10, 5010.3]; // the timer clock saw them elapse
  const outcome = await look('turn', { repo: OURS }, {
    ppid: PID,
    now: () => wall.shift(),
    clock: () => ticks.shift(),
    read: async () => { throw Object.assign(new Error('timed out'), { name: 'TimeoutError' }); },
  });

  assert.equal(outcome.act, 'none');
  const [, ms] = noClears(claims)[0].match(/after (\d+) ms\)$/);
  assert.ok(Number(ms) >= 5000, `${ms} ms`);
});

test('a timed-out read logs at least its timeout, even when the timer clock reads it short', async (t) => {
  const claims = scratchHome(t);
  stampPosted(claims, handoffItem().id);
  const ticks = [10, 5008.6]; // the monotonic clock measures 4998.6 ms: the abort fired a fraction early
  await look('turn', { repo: OURS }, {
    ppid: PID,
    clock: () => ticks.shift(),
    read: async () => { throw Object.assign(new Error('timed out'), { name: 'TimeoutError' }); },
  });

  assert.match(noClears(claims)[0], /after 5000 ms\)$/);
});

test('a read that fails for another reason keeps its measured wait', async (t) => {
  const claims = scratchHome(t);
  stampPosted(claims, handoffItem().id);
  const ticks = [10, 20.2];
  await look('turn', { repo: OURS }, {
    ppid: PID,
    clock: () => ticks.shift(),
    read: async () => { throw Object.assign(new Error('refused'), { code: 'ECONNREFUSED' }); },
  });

  assert.match(noClears(claims)[0], /ECONNREFUSED after 11 ms\)$/);
});

test('a throw from outside the deck read is not logged as the deck not answering', async (t) => {
  const claims = scratchHome(t);
  const handoff = handoffItem();
  stampPosted(claims, handoff.id);

  const outcome = await look('turn', { repo: OURS }, { ...session, read: async () => null });

  assert.equal(outcome.act, 'none');
  const logged = noClears(claims);
  assert.equal(logged.length, 1, logged.join('\n'));
  assert.match(logged[0], new RegExp(`^mod: no clear ${PID} \\(the look threw: TypeError: `));
  assert.ok(!logged[0].includes('did not answer'), logged[0]);
});

test('a failed look of the wake op logs nothing and answers none', async (t) => {
  const claims = scratchHome(t);
  fs.mkdirSync(claims, { recursive: true });

  const outcome = await look('failed', { op: 'wake', why: 'x\ny' }, session);

  assert.equal(outcome.act, 'none');
  assert.deepEqual(logLines(claims), []);
});

test('posted no hand-off is logged only beside a fresh foreign stamp', async (t) => {
  const claims = scratchHome(t);
  const other = PID + 7;
  const now = Date.now();
  const deps = { ...session, now: () => now, read: async () => { throw new Error('a session that posted nothing reads nothing'); } };
  fs.mkdirSync(claims, { recursive: true });

  assert.equal((await look('turn', { repo: OURS }, deps)).act, 'none');
  assert.deepEqual(noClears(claims), [], 'no stamp at all: 0 lines');

  const foreign = handoffItem();
  stampPosted(claims, foreign.id, other);
  const stale = new Date(now - 61 * MINUTE);
  fs.utimesSync(path.join(claims, `posted-${other}.stamp`), stale, stale);
  await look('turn', { repo: OURS }, deps);
  assert.deepEqual(noClears(claims), [], 'a foreign stamp over 60 min old: 0 lines');

  const future = new Date(now + 10 * MINUTE);
  fs.utimesSync(path.join(claims, `posted-${other}.stamp`), future, future);
  await look('turn', { repo: OURS }, deps);
  assert.deepEqual(noClears(claims), [], 'a foreign stamp dated ahead of the clock: 0 lines');

  const fresh = new Date(now - 10 * MINUTE);
  fs.utimesSync(path.join(claims, `posted-${other}.stamp`), fresh, fresh);
  await look('turn', { repo: OURS }, deps);
  const lines = noClears(claims);
  assert.equal(lines.length, 1, 'a foreign stamp under 60 min old: 1 line');
  assert.ok(lines[0].startsWith(`mod: no clear ${PID} (`), lines[0]);
  assert.match(lines[0], new RegExp(`\\b${other}\\b`), 'the line names the other pid');
});

test('the failed op takes only its literals', async (t) => {
  const claims = scratchHome(t);
  process.env.PILOT_DECK_PORT = '1'; // the op reads nothing
  for (const argv of [
    ['failed'],
    ['failed', '--op', 'turn'],
    ['failed', '--why', 'threw'],
    ['failed', '--op', 'wake', '--why', 'exited'],
    ['failed', '--op', 'failed', '--why', 'exited'],
    ['failed', '--op', 'turn', '--why', 'refused'],
    ['failed', '--op', 'turn', '--why', 'x\nmod: cleared itm_0bad'],
    ['failed', '--op', 'turn', '--why', 'threw', '--id', 'itm_0123456789ab'],
    ['turn', '--op', 'turn'],
    ['unstarted', '--id', 'itm_0123456789ab', '--why', 'exited'],
  ]) {
    const { code, lines } = await cli(argv);
    assert.equal(code, 2, `${JSON.stringify(argv)} is refused`);
    assert.deepEqual(lines, []);
  }
  const failedLines = () => logLines(claims).filter((line) => line.includes('mod: look failed')).map((line) => line.slice(line.indexOf(' ') + 1));
  assert.deepEqual(failedLines(), [], 'a refusal logs nothing');

  let count = 0;
  for (const op of ['turn', 'open', 'cleared', 'uncompacted']) {
    for (const why of ['exited', 'unparsed', 'threw']) {
      const { code, lines } = await cli(['failed', '--op', op, '--why', why]);
      count += 1;
      assert.equal(code, 0);
      assert.deepEqual(lines.map((line) => JSON.parse(line)), [{ act: 'none', why }]);
      assert.equal(failedLines().length, count, `${op} ${why}: one line`);
      assert.equal(failedLines().at(-1), `mod: look failed ${op} (${why})`);
    }
  }
});

// --- handoff-trace S2: the look records why it held a hand-off and how long its read took -----------------

/** This home's `held` trace rows, as `pilot trace` reads them. */
const heldRows = () => traceRows().filter((row) => row.step === 'held').map(({ step: name, kind, item, reason }) => ({ step: name, kind, item, reason }));

/** A loopback port just let go, so a connect to it is refused (fetch itself blocks port 1 before any socket). */
async function closedPort() {
  const server = http.createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

/** This home's `mod: deck read` lines, the timestamp dropped. */
const readLines = (claims) => logLines(claims).filter((line) => line.includes('mod: deck read ')).map((line) => line.slice(line.indexOf(' ') + 1));

test('a timed-out turn read is held with its reason', async (t) => {
  const cases = [
    // fetch's own abort, against a deck that holds the read
    ['deck timeout', async (st) => {
      await deckSlow(st, [], 5000);
      const url = `http://127.0.0.1:${process.env.PILOT_DECK_PORT}/api/tool`;
      return () => fetch(url, { method: 'POST', headers: bearer(), signal: AbortSignal.timeout(50) });
    }],
    // the real default read against a port nothing listens on
    ['deck refused', async () => { process.env.PILOT_DECK_PORT = String(await closedPort()); return undefined; }],
    ['deck error', async () => async () => { throw new Error('the deck answered deck_read with 500'); }],
  ];
  for (const [reason, arrange] of cases) {
    await t.test(reason, async (st) => {
      const claims = scratchHome(st);
      const ours = handoffItem();
      stampPosted(claims, ours.id);
      const read = await arrange(st);

      const outcome = await look('turn', { repo: OURS }, read ? { ...session, read } : session);

      assert.equal(outcome.act, 'none');
      assert.deepEqual(heldRows(), [{ step: 'held', kind: 'handoff', item: ours.id, reason }]);
      assert.deepEqual(readLines(claims).filter((line) => line.includes('answered in')), [], 'no answered line for a read that failed');
    });
  }
});

test("a held row leaves the trace's tail where it was, and is the reason a failed press records", async (t) => {
  const claims = scratchHome(t);
  const ours = handoffItem();
  stampPosted(claims, ours.id);
  step({ step: 'posted', kind: 'handoff', item: ours.id }); // the real writer, as `pilot handoff` writes it
  step({ step: 'handed', kind: 'handoff', item: ours.id });

  await look('turn', { repo: OURS }, { ...session, read: async () => { throw Object.assign(new Error('timed out'), { name: 'TimeoutError' }); } });

  assert.match(timeline(traceRows(), ours.id, Date.now()).tail, /^waiting: cleared, /);
  assert.equal(failedReason(traceRows(), ours.id), 'deck timeout');
});

test('every decline names its code', async (t) => {
  const reasons = [
    ['cooldown', async (claims, ours, deps) => {
      const first = handoffItem();
      stampPosted(claims, first.id);
      assert.equal((await look('turn', { repo: OURS }, deps([first]))).act, 'clear');
      stampPosted(claims, ours.id);
      return deps([ours]);
    }],
    ['closed', async (claims, ours, deps) => deps([{ ...ours, resolvedAt: new Date().toISOString() }])],
    ['superseded', async (claims, ours, deps) => deps([ours, handoffItem()])],
    ['picked up', async (claims, ours, deps) => { fs.writeFileSync(path.join(claims, `handoff-${ours.id}.claim`), ''); return deps([ours]); }],
    ['claimed', async (claims, ours, deps) => { fs.writeFileSync(path.join(claims, `clear-typed-${ours.id}.claim`), ''); return deps([ours]); }],
    ['look threw', async (claims, ours, deps) => deps(null)], // a read answering null fails outside the read
  ];
  for (const [reason, arrange] of reasons) {
    await t.test(reason, async (st) => {
      const claims = scratchHome(st);
      const ours = handoffItem();
      stampPosted(claims, ours.id);
      const deps = (items) => ({ ...session, read: async () => items });

      const outcome = await look('turn', { repo: OURS }, await arrange(claims, ours, deps));

      assert.equal(outcome.act, 'none');
      assert.deepEqual(heldRows(), [{ step: 'held', kind: 'handoff', item: ours.id, reason }]);
    });
  }
  await t.test('a session that posted nothing', async (st) => {
    const claims = scratchHome(st);
    const foreign = handoffItem();
    stampPosted(claims, foreign.id, PID + 1); // a fresh foreign stamp, so the decline is logged
    const fresh = new Date(Date.now() - MINUTE);
    fs.utimesSync(path.join(claims, `posted-${PID + 1}.stamp`), fresh, fresh);
    assert.equal((await look('turn', { repo: OURS }, { ...session, read: async () => [foreign] })).act, 'none');
    assert.equal(noClears(claims).length, 1);
    assert.deepEqual(heldRows(), [], 'no held row');
  });
});

test('a slow but answered read is timed', async (t) => {
  const claims = scratchHome(t);
  const ours = handoffItem();
  stampPosted(claims, ours.id);
  const ticks = [1000, 1300.2]; // the read answered 300.2 ms after it was asked

  const outcome = await look('turn', { repo: OURS }, { ...session, clock: () => ticks.shift(), read: async () => [handoffItem(), ours] });

  assert.deepEqual(outcome, { act: 'clear', id: ours.id });
  assert.deepEqual(readLines(claims), ['mod: deck read turn answered in 301 ms (2 items)']);
});

test('a failed cleared read is said', async (t) => {
  const claims = scratchHome(t);
  const ours = handoffItem();
  stampPosted(claims, ours.id);
  fs.writeFileSync(path.join(claims, `handoff-${ours.id}.claim`), ''); // the lane has marked it
  process.env.PILOT_DECK_PORT = String(await closedPort()); // the real default read, refused

  const outcome = await look('cleared', { repo: OURS, id: ours.id }, { ...session, settleMs: 0 });

  assert.deepEqual(outcome, { act: 'submit', id: ours.id, prompt: 'Pick up the hand-off on the deck.' });
  const lines = readLines(claims);
  assert.equal(lines.length, 1, lines.join('\n'));
  assert.match(lines[0], /^mod: deck read cleared: the deck did not answer: ECONNREFUSED after \d+ ms$/);
});

test('an answered cleared read is timed', async (t) => {
  const claims = scratchHome(t);
  const ours = handoffItem();
  stampPosted(claims, ours.id);
  fs.writeFileSync(path.join(claims, `handoff-${ours.id}.claim`), '');
  const ticks = [50, 62.5];

  await look('cleared', { repo: OURS, id: ours.id }, { ...session, settleMs: 0, clock: () => ticks.shift(), read: async () => [ours] });

  assert.deepEqual(readLines(claims), ['mod: deck read cleared answered in 13 ms (1 items)']);
});

test('a let-go is idle', async (t) => {
  const claims = scratchHome(t);
  const ours = handoffItem();
  stampPosted(claims, ours.id);
  markIdleHandoff(ours.id);

  await look('cleared', { repo: OURS, id: ours.id }, { ...session, settleMs: 0, read: async () => [ours] });

  const letgo = traceRows().filter((row) => row.step === 'letgo');
  assert.deepEqual(letgo.map(({ item, reason }) => ({ item, reason })), [{ item: ours.id, reason: 'idle' }]);
  assert.deepEqual(readLines(claims), [], 'a let-go reads nothing, so times nothing');
});

test('the session pid is CLAUDE_PID, else the parent', () => {
  assert.equal(sessionPid({ CLAUDE_PID: '4242' }, 7), 4242);
  assert.equal(sessionPid({}, 7), 7);
  for (const CLAUDE_PID of ['', '0', '-3', '1.5', 'abc']) assert.equal(sessionPid({ CLAUDE_PID }, 7), 7);
});

// --- compaction-trial S1: compact in place of a clear ------------------------------------------------------

/** A posted hand-off whose session's transcript holds `rows`, and the look on it. */
function filled(t, rows = [call(230_000)], over = {}) {
  const claims = scratchHome(t);
  const repo = path.join(claims, 'repo'); // a real folder: the switch is read there
  fs.mkdirSync(repo, { recursive: true });
  const handoff = { ...handoffItem(), repo, ...over };
  stampPosted(claims, handoff.id);
  const transcript = writeSession(path.join(claims, 'transcripts'), rows);
  const deps = { ...session, settleMs: 50, read: async () => [handoff] };
  return {
    claims, handoff, transcript, deps, repo,
    turn: (args = { transcript }) => look('turn', { repo, ...args }, deps),
    after: (op, args = {}) => look(op, { repo, id: handoff.id, ...args }, deps),
    lane: (name) => fs.writeFileSync(path.join(claims, `${name}-${handoff.id}.claim`), ''),
  };
}

const said = (claims, pattern) => logLines(claims).filter((line) => pattern.test(line));

test('a full pilot session compacts, and its one line holds both sizes and its number', async (t) => {
  const { claims, handoff, turn, after, lane } = filled(t);

  assert.deepEqual(await turn(), { act: 'compact', id: handoff.id });
  lane('compacted');
  const outcome = await after('cleared', { before: '230000', after: '7071' });

  assert.equal(outcome.act, 'submit');
  assert.deepEqual(said(claims, /mod: compacted /).map((line) => /number .*7071/.exec(line)?.[0]), ['number 1, before 230000, after 7071']);
  const [row] = traceRows().filter(({ step: name }) => name === 'compacted');
  assert.deepEqual([row.item, row.session, row.tokens], [handoff.id, SESSION, 230_000]);
  assert.equal(fs.existsSync(path.join(claims, `posted-${PID}.stamp`)), false, 'the hand-off is over');
});

test('a compaction whose sizes were not read says so and carries on', async (t) => {
  const { claims, turn, after, lane } = filled(t);
  await turn();
  lane('compacted');

  assert.equal((await after('cleared')).act, 'submit');
  assert.equal(said(claims, /mod: compacted .*before unread, after unread/).length, 1);
});

test('everyone else keeps the clear', async (t) => {
  const cases = {
    'a hand-off that starts the next ticket': [undefined, { next: 'itm_aaaaaaaaaaaa' }],
    'a size under the advisory mark': [[call(200_000)], {}],
    'a third fill': [[call(230_000), boundary(), call(60_000), boundary('auto'), call(60_000), call(230_000)], {}],
  };
  for (const [name, [rows, over]] of Object.entries(cases)) {
    await t.test(name, async (inner) => {
      const { handoff, turn } = filled(inner, rows, over);
      assert.deepEqual(await turn(), { act: 'clear', id: handoff.id });
    });
  }
  await t.test('a mod that passes no transcript', async (inner) => {
    const { handoff, turn } = filled(inner);
    assert.deepEqual(await turn({}), { act: 'clear', id: handoff.id });
  });
  await t.test('an idle hand-off, which is then let go', async (inner) => {
    const { handoff, turn, after } = filled(inner);
    markIdleHandoff(handoff.id);
    assert.equal((await turn()).act, 'clear');
    assert.deepEqual(await after('cleared'), { act: 'letgo', id: handoff.id });
  });
  await t.test('a session that posted no hand-off, as a lander or a self-right agent', async (inner) => {
    const { transcript, deps, repo } = filled(inner);
    assert.equal((await look('turn', { repo, transcript }, { ...deps, ppid: PID + 1 })).act, 'none');
  });
});

test('a hand-over that never came clears, and the clear is then waited for as today', async (t) => {
  const { claims, handoff, turn, after, lane } = filled(t);
  await turn();

  assert.deepEqual(await after('cleared'), { act: 'clear', id: handoff.id });
  assert.equal(said(claims, /nothing handed over/).length, 1);
  lane('handoff');
  assert.equal((await after('cleared')).act, 'submit');
  assert.equal(said(claims, /mod: compacted /).length, 1, 'the clear is not logged as a compaction');
});

test('a failed compaction clears an open hand-off and leaves a closed one', async (t) => {
  const { claims, handoff, turn, after, deps } = filled(t);
  await turn();
  assert.deepEqual(await after('uncompacted', { why: 'threw' }), { act: 'clear', id: handoff.id });
  assert.equal(said(claims, /threw/).length, 1);

  deps.read = async () => [{ ...handoff, resolvedAt: new Date().toISOString() }];
  assert.equal((await after('uncompacted', { why: 'skipped' })).act, 'none');

  deps.read = async () => { throw new Error('no deck'); };
  assert.equal((await after('uncompacted', { why: 'threw' })).act, 'none');
  assert.equal(said(claims, /not cleared, the deck did not answer/).length, 1);
});

test('a failed compaction does not clear for a hand-off another session has picked up', async (t) => {
  const { claims, turn, after, lane } = filled(t);
  await turn();
  lane('handoff');

  assert.equal((await after('uncompacted', { why: 'threw' })).act, 'none');
  assert.equal(said(claims, /not cleared, another session has picked it up/).length, 1);
});

test('a compaction handed over takes the hand-off from every later start', async (t) => {
  const { handoff, turn, after, lane } = filled(t);
  await turn();
  lane('compacted');

  assert.equal((await after('cleared')).act, 'submit');
  assert.ok(laneMarked(handoff.id));
});

test('a compaction whose hand-off another session took hands nothing over and does not clear', async (t) => {
  const { claims, turn, after, lane } = filled(t);
  await turn();
  lane('handoff');

  assert.equal((await after('cleared', { before: '230000' })).act, 'none');
  assert.equal(said(claims, /mod: compacted .*another session has picked it up/).length, 1);
  assert.equal(traceRows().filter(({ step: name }) => name === 'compacted').length, 0);
});

test('open says whether the hand-off is open and taken, and keeps a waiting compaction from going stale', async (t) => {
  const { claims, handoff, turn, after, lane, deps } = filled(t);
  await turn();
  const mark = path.join(claims, `compact-${handoff.id}.stamp`);
  fs.utimesSync(mark, new Date(0), new Date(0));

  assert.deepEqual(await after('open'), { act: 'open', id: handoff.id, taken: false });
  assert.ok(Date.now() - fs.statSync(mark).mtimeMs < 60_000, 'the mark is fresh again');
  lane('handoff');
  assert.equal((await after('open')).taken, true);
  assert.equal(fs.existsSync(mark), false, 'a reset given up drops its mark');
  deps.read = async () => [];
  assert.equal((await after('open')).act, 'none');
});

test('a waiting compaction given up drops its mark, and one Claude Code made meanwhile is not made again', async (t) => {
  await t.test('the deck did not answer', async (inner) => {
    const { claims, handoff, turn, after, deps } = filled(inner);
    await turn();
    deps.read = async () => { throw new Error('no deck'); };
    assert.equal((await after('open')).act, 'none');
    assert.equal(fs.existsSync(path.join(claims, `compact-${handoff.id}.stamp`)), false);
  });
  await t.test('the lane has handed the record to a compaction already', async (inner) => {
    const { handoff, turn, after, lane } = filled(inner);
    await turn();
    lane('compacted');
    assert.equal((await after('open')).taken, true);
    assert.ok(laneMarked(handoff.id), 'and no later start is handed it');
  });
});

test('the switch turns the trial off from the next hand-off', async (t) => {
  const { claims, handoff, turn } = filled(t);
  fs.writeFileSync(path.join(process.env.HOME, '.gitconfig'), '[pilot]\n\tcompaction = off\n');

  assert.deepEqual(await turn(), { act: 'clear', id: handoff.id });
  assert.equal(said(claims, /mod: clears .*pilot\.compaction is off/).length, 1);
});

test('the compaction flags take only their shapes', async (t) => {
  scratchHome(t);
  const id = 'itm_0123456789ab';
  const refused = [
    ['turn', '--transcript', `${SESSION}.jsonl`],
    ['turn', '--transcript', path.join(os.tmpdir(), 'other.jsonl')],
    ['cleared', '--id', id, '--transcript', path.join(os.tmpdir(), `${SESSION}.jsonl`)],
    ['cleared', '--id', id, '--before', '-1'],
    ['uncompacted', '--id', id],
    ['uncompacted', '--id', id, '--why', 'bored'],
    ['open'],
  ];
  for (const argv of refused) assert.deepEqual(await cli(argv), { code: 2, lines: [] }, argv.join(' '));
});
