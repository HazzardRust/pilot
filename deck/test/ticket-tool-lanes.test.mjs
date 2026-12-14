/**
 * S5 of idle-main-lane (spec 5; L2): `deck_ticket co-pilot` and `release` end their reply with the
 * main lane's clause, the daemon's own (`lanesOf(repo).stageClause`), so the pilot reads what its
 * lane holds on the line that sets or frees its co-pilot. Every test takes its own store.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

import { aTicket, deckOnAPort, postStored, takeLive } from '../testUtils.mjs';

const REPO = path.resolve('D:/work/pilot');

const deckTicket = async (base, args) => {
  const answer = await fetch(`${base}/api/tool`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'deck_ticket', arguments: args }),
  });
  const said = await answer.json();
  return said.content?.[0]?.text ?? said.error;
};

test('co-pilot answers with an empty main lane and its pick', async (t) => {
  const base = await deckOnAPort(t);
  const building = aTicket('building', 'yellow', REPO);
  const queued = aTicket('queued', 'red', REPO);

  assert.equal(await deckTicket(base, { id: building.id, action: 'co-pilot' }), `Co-pilot ${building.id}: live. Yellow: held by ${building.id}. Planning: empty, next ${queued.id}. Concluding: empty.`);
});

test('release answers with a live main ticket', async (t) => {
  const base = await deckOnAPort(t);
  const building = aTicket('building', 'yellow', REPO);
  const live = takeLive(aTicket('live', 'red', REPO).id);

  await deckTicket(base, { id: building.id, action: 'co-pilot' });
  assert.equal(await deckTicket(base, { id: building.id, action: 'release' }), `Co-pilot ${building.id}: released. Yellow: empty, next ${building.id}. Planning: ${live.id} live. Concluding: empty.`);
});

test('release with nothing queued says the lane is empty', async (t) => {
  const base = await deckOnAPort(t);
  const building = aTicket('building', 'yellow', REPO);

  await deckTicket(base, { id: building.id, action: 'co-pilot' });
  assert.equal(await deckTicket(base, { id: building.id, action: 'release' }), `Co-pilot ${building.id}: released. Yellow: empty, next ${building.id}. Planning: empty. Concluding: empty.`);
});

// paused-no-successor spec 2 (L4): a released ticket a blocking question holds is named blocked, never successor.
test('the release answer names the blocker, not a successor', async (t) => {
  const base = await deckOnAPort(t);
  const paused = aTicket('paused', 'yellow', REPO);
  const question = postStored({ kind: 'question', title: 'Which way?', body: 'Pick one.', repo: REPO, ticket: paused.id, blocking: true });

  await deckTicket(base, { id: paused.id, action: 'co-pilot' });
  assert.equal(await deckTicket(base, { id: paused.id, action: 'release' }), `Co-pilot ${paused.id}: released. Yellow: empty, blocked: ${paused.id} on ${question.id}. Planning: empty. Concluding: empty.`);
  const runnable = aTicket('runnable', 'yellow', REPO);
  await deckTicket(base, { id: paused.id, action: 'co-pilot' });
  assert.equal(await deckTicket(base, { id: paused.id, action: 'release' }), `Co-pilot ${paused.id}: released. Yellow: empty, next ${runnable.id}. Planning: empty. Concluding: empty.`);
});

test('a second repository\'s ticket reads its own main lane', async (t) => {
  const base = await deckOnAPort(t);
  aTicket('queued here', 'red', REPO);
  const elsewhere = aTicket('building elsewhere', 'yellow', path.resolve('D:/work/other'));

  assert.equal(await deckTicket(base, { id: elsewhere.id, action: 'co-pilot' }), `Co-pilot ${elsewhere.id}: live. Yellow: held by ${elsewhere.id}. Planning: empty. Concluding: empty.`);
});
