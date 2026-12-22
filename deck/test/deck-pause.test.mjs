/** S5 of deck-message-events (spec 7; L9): the user's deck-wide pause, its store, its two routes, its lanes and its control. */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { lanesFrom, lanesOf } from '../lanes.mjs';
import { readDeck } from '../store-core.mjs';
import { runTool } from '../server-tools.mjs';
import { addReply, currentSeq } from '../store.mjs';
import { aTicket, deckOnAPort, tempDeck } from '../testUtils.mjs';

// Imported so that a missing module fails the tests that use it, not the file.
const { pauseOf, setPause } = await import('../deck-pause.mjs').catch(() => ({}));

const REPO = 'D:/work/alpha';
const queued = [{ kind: 'ticket', id: 'itm_g1', title: 'g1', repo: REPO, state: 'red' }];

test('a paused deck refuses nothing', () => {
  const options = { switching: {}, coPilot: null };
  const running = lanesFrom(queued, REPO, options);
  assert.equal(running.refusal, 'planning lane empty; itm_g1 is queued — deck_ticket take it first');
  assert.equal('paused' in running, false, 'an unpaused answer is as it was');

  assert.deepEqual(lanesFrom(queued, REPO, { ...options, paused: true }), { ...running, refusal: null, paused: true });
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
