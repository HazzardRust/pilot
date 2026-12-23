/** S5 of deck-message-events (spec 7; L9): the user's deck-wide pause, its store, its two routes, its lanes and its control. */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

import { LANE_LINES, lanesFrom, lanesOf } from '../lanes.mjs';
import { recordAnswer } from '../record-answer.mjs';
import { readDeck } from '../store-core.mjs';
import { releaseCoPilot, setCoPilot } from '../store-runs.mjs';
import { runTool } from '../server-tools.mjs';
import { addReply, currentSeq } from '../store.mjs';
import { aTicket, deckOnAPort, postStored, tempDeck } from '../testUtils.mjs';

const { lanesNotice } = createRequire(import.meta.url)('../../hooks/session-handoff.js');
// Imported so that a missing module fails the tests that use it, not the file.
const { pauseOf, setPause } = await import('../deck-pause.mjs').catch(() => ({}));

const REPO = 'D:/work/alpha';
const queued = [{ kind: 'ticket', id: 'itm_g1', title: 'g1', repo: REPO, state: 'red' }];

const ticket = (id, state, more = {}) => ({ kind: 'ticket', id, title: id, repo: REPO, state, ...more });
const signed = { artefact: 'docs/design/x/architecture.md', branch: 'feat/x', sha: 'a'.repeat(40), sliceCount: 3 };
const granted = (id) => ticket(id, 'yellow', { plan: { ...signed, grantedAt: '2026-10-11T10:00:00.000Z' } });
const lanes = (items, options = {}) => lanesFrom(items, REPO, { switching: {}, coPilot: null, ...options });
const BARE = {
  planning: 'planning: empty', concluding: 'concluding: empty', coPilot: 'co-pilot: none',
  stageClause: 'Planning: empty. Concluding: empty', yellowClause: 'Yellow: empty', refusal: null, blocked: null, paused: true,
};

test('a paused deck names no new work', () => {
  const running = lanes(queued);
  assert.equal(running.refusal, 'planning lane empty; itm_g1 is queued — deck_ticket take it first');
  assert.equal('paused' in running, false, 'an unpaused answer is as it was');

  for (const next of [
    queued[0], ticket('itm_r1', 'red', { recut: { from: 'b'.repeat(40), why: 'drift' } }), ticket('itm_g1', 'green'),
    ticket('itm_y1', 'yellow', { plan: signed }), ticket('itm_y2', 'yellow', { plan: { ...signed, sliceCount: 1 } }),
  ]) {
    assert.match(JSON.stringify(lanes([next])), new RegExp(`next ${next.id}`), 'named while the deck runs');
    assert.deepEqual(lanes([next], { paused: true }), BARE, next.id);
  }
  for (const [key, shape] of LANE_LINES) assert.match(BARE[key], shape);
  assert.equal(lanesNotice(BARE), 'Lanes now:\nplanning: empty\nconcluding: empty\nco-pilot: none', 'the session start echoes them');
});

test('a paused deck still shows the work in hand', () => {
  const all = [ticket('itm_r1', 'red', { live: true }), ticket('itm_g1', 'green', { live: true }), granted('itm_y1'), ticket('itm_y2', 'yellow', { plan: signed })];
  const held = { coPilot: { ticket: 'itm_y1', live: true } };
  assert.deepEqual(lanes(all, { ...held, paused: true }), { ...lanes(all, held), paused: true });

  const switching = { switching: { planning: { from: null, to: 'itm_g1', at: '2026-10-11T10:00:00.000Z' } } };
  assert.equal(lanes(queued, { ...switching, paused: true }).planning, lanes(queued, switching).planning, 'a pending switch');

  const released = { coPilot: { ticket: 'itm_y1', live: false } };
  assert.equal(lanes(all, released).coPilot, 'co-pilot: empty → successor itm_y1; next itm_y2');
  const paused = lanes(all, { ...released, paused: true });
  assert.equal(paused.coPilot, 'co-pilot: empty → successor itm_y1', 'its successor is owed, the next ticket is not');
  assert.equal(paused.yellowClause, 'Yellow: empty, successor itm_y1');
  assert.equal(lanes([granted('itm_y1')], { paused: true }).coPilot, 'co-pilot: none runnable: itm_y1 orphaned', 'a skipped ticket names no work to take');
});

test('a paused deck hands a new session only a yellow ticket in hand', (t) => {
  tempDeck(t);
  const aSigned = (title) => postStored({ kind: 'ticket', title, body: 'spec', repo: REPO, state: 'yellow', plan: signed }).id;
  const [ahead, id] = [aSigned('ahead in the queue'), aSigned('in hand')];
  const yellow = () => recordAnswer(new URLSearchParams({ repo: REPO })).yellow?.ticket.id;
  setPause(true, 'user');
  assert.equal(yellow(), undefined, 'nobody holds it, so it is new work');
  setPause(false, 'user');
  assert.equal(yellow(), ahead, 'the head is served again on Resume');
  setCoPilot(id, true);
  setPause(true, 'user');
  assert.equal(yellow(), id, 'a live co-pilot holds it');
  releaseCoPilot(REPO);
  assert.equal(yellow(), id, 'its successor is owed');
});

test('the next ticket is named again on Resume', (t) => {
  tempDeck(t);
  const { id, repo } = aTicket('queued', 'red');
  const running = lanesOf(repo);
  assert.equal(running.planning, `planning: empty → next ${id}`);
  setPause(true, 'user');
  assert.equal(lanesOf(repo).planning, 'planning: empty');
  setPause(false, 'user');
  assert.deepEqual(lanesOf(repo), running);
});

test('the pause is stored and survives', (t) => {
  tempDeck(t);
  assert.equal(pauseOf(readDeck()), null, 'a store without the field is not paused');
  assert.equal(setPause(false, 'user'), null, 'off while off stays off');

  const first = setPause(true, 'user');
  assert.equal(first.by, 'user');
  assert.ok(Number.isFinite(Date.parse(first.at)), first.at);
  assert.deepEqual(pauseOf(readDeck()), first, 'read back from deck.json');
  assert.equal(lanesOf(REPO).paused, true, 'the lanes read the stored pause');

  assert.deepEqual(setPause(true, 'pilot'), first, 'on while on keeps the first pause');
  assert.deepEqual(pauseOf(readDeck()), first);

  assert.equal(setPause(false, 'pilot'), null);
  assert.equal(pauseOf(readDeck()), null);
  assert.equal('paused' in lanesOf(REPO), false);
});

test('a malformed pause reads as none', () => {
  const at = '2026-10-11T10:00:00.000Z';
  for (const pause of [undefined, null, true, 'on', [], {}, { at }, { at: 'soon', by: 'user' }, { at: 5, by: 'user' }, { at, by: 'someone' }]) {
    assert.equal(pauseOf({ pause }), null, JSON.stringify(pause));
  }
  assert.deepEqual(pauseOf({ pause: { at, by: 'pilot', extra: 1 } }), { at, by: 'pilot' });
});

/** A write as its caller sends it: a form with an Origin, or JSON with none. */
const post = (base, route, body, headers = {}) =>
  fetch(`${base}${route}`, { method: 'POST', redirect: 'manual', headers, body });
const press = (base, fields, headers) => post(base, '/pause', new URLSearchParams(fields), headers);
const stored = () => pauseOf(readDeck());

test("the home's press pauses", async (t) => {
  const base = await deckOnAPort(t);
  const foreign = await press(base, { pause: 'on', back: '/' }, { origin: 'http://evil.example' });
  assert.equal(foreign.status, 403);
  const bare = await press(base, { pause: 'on', back: '/' });
  assert.equal(bare.status, 403, 'no Origin is not the page either');
  const neither = await press(base, { pause: 'maybe' }, { origin: base });
  assert.equal(neither.status, 400);
  assert.equal(stored(), null, 'a refused press pauses nothing');

  const on = await press(base, { pause: 'on', back: '/?run=x' }, { origin: base });
  assert.deepEqual([on.status, on.headers.get('location')], [303, '/?run=x']);
  assert.equal(stored().by, 'user');

  const off = await press(base, { pause: 'off', back: '//evil.example' }, { origin: base });
  assert.deepEqual([off.status, off.headers.get('location')], [303, '/'], 'a back that is not a path on this deck goes home');
  assert.equal(stored(), null);
});

test('the API pauses for the pilot, behind the bearer', async (t) => {
  const base = await deckOnAPort(t, { secret: 'the-secret' });
  const json = { 'content-type': 'application/json' };
  const bearer = { ...json, authorization: 'Bearer the-secret' };
  const ask = (pause, headers = bearer) => post(base, '/api/pause', JSON.stringify({ pause }), headers);

  assert.equal((await ask('on', json)).status, 401);
  assert.equal((await ask('maybe')).status, 400);
  assert.equal((await post(base, '/api/pause', 'null', bearer)).status, 400, 'a body that is no object');
  assert.equal(stored(), null);

  const on = await ask('on');
  assert.equal(on.status, 200);
  assert.deepEqual(await on.json(), { paused: true, at: stored().at });
  assert.equal(stored().by, 'pilot');
  assert.deepEqual(await (await ask('off')).json(), { paused: false });
  assert.equal(stored(), null);
});

test('a user reply still wakes', async (t) => {
  tempDeck(t);
  const live = aTicket('In hand', 'red', REPO);
  setPause(true, 'user');
  const since = currentSeq();
  addReply(live.id, 'carry on');
  assert.deepEqual([lanesOf(REPO).refusal, lanesOf(REPO).paused], [null, true]);

  const wait = async () => JSON.parse((await runTool('deck_wait', { repo: REPO, author: 'pilot', untaken: true, since, timeout: 1000 })).content[0].text);
  assert.deepEqual((await wait()).replies.map((reply) => [reply.itemId, reply.text]), [[live.id, 'carry on']]);
  assert.deepEqual((await wait()).replies, [], 'handed over once');
});

test('the home draws Pause, then since when and Resume', async (t) => {
  const base = await deckOnAPort(t);
  const strip = async () => (await (await fetch(`${base}/`)).text()).match(/<aside class="strip right">(.*?)<\/aside>/s)?.[1] ?? '';
  const running = await strip();
  assert.match(running, /action="\/pause"[^>]*>.*name="pause" value="on".*>Pause deck<\/button>/);
  assert.doesNotMatch(running, /Deck paused since/);

  const { at } = setPause(true, 'user');
  const paused = await strip();
  assert.match(paused, /action="\/pause"[^>]*>.*name="pause" value="off".*>Resume deck<\/button>/);
  assert.ok(paused.includes(`Deck paused since <time datetime="${at}">`), paused);
});
