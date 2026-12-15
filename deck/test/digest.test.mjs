/**
 * resume-handed-needs spec 4 (S3, A1): the start's digest of this directory's long and crew threads. `digestsOf` is
 * pure over the items, so each fixture is a plain list, never a store.
 */

import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';

import { digestsOf } from '../digest.mjs';

const REPO = path.join('D:', 'work', 'digest');
const OTHER = path.join('D:', 'work', 'elsewhere');
const at = (minute) => new Date(Date.UTC(2026, 11, 1, 10, minute)).toISOString();

/** A pilot-owned question of `count` messages, the post among them, alternating pilot and user, the user last. */
function longThread(id, count, minute = 0, extra = {}) {
  const replies = Array.from({ length: count - 1 }, (_, index) => {
    const user = (count - 1 - index) % 2 === 1;
    return user
      ? { from: 'user', text: `user word ${index}`, repliedAt: at(minute + index), seq: index + 1 }
      : { from: 'pilot', author: 'pilot', text: `pilot word ${index}\nsecond line`, repliedAt: at(minute + index), seq: index + 1 };
  });
  return { id, kind: 'question', title: `Thread ${id}`, body: 'the post', repo: REPO, owner: 'pilot', postedAt: at(minute), replies, ...extra };
}

test('a long thread is 3 lines with the user\'s words', () => {
  const said = 'Keep port 4321,\n  and never "touch" the store — ünïcode too.';
  const thread = longThread('itm_long00000001', 9);
  thread.replies[6] = { from: 'user', text: said, repliedAt: at(6), seq: 7 };
  thread.replies[7] = { from: 'architect', author: 'architect', text: 'Port kept; store left alone.\nDetail follows.', repliedAt: at(7), seq: 8 };
  const { digests, more } = digestsOf([thread], REPO, []);

  assert.equal(digests.length, 1);
  const [digest] = digests;
  assert.equal(digest.id, 'itm_long00000001');
  assert.equal(digest.head, 'itm_long00000001 question pilot architect replied 9 msgs: Thread itm_long00000001');
  assert.equal(digest.said, said, 'the last user reply, byte-equal');
  assert.equal(digest.gist, 'Port kept; store left alone.', 'the newest agent message\'s first line (A1)');
  assert.deepEqual(Object.keys(digest).sort(), ['gist', 'head', 'id', 'said'], 'three lines and the id');
  assert.deepEqual(more, []);
});

test('a deck line after the agent\'s reply is not the gist (A1)', () => {
  const thread = longThread('itm_deckline0001', 9);
  thread.replies[7] = { from: 'architect', author: 'architect', text: 'Port kept.\nDetail follows.', repliedAt: at(7), seq: 8 };
  thread.replies.push({ from: 'deck', author: 'deck', text: 'Paused: no reply.', repliedAt: at(9), seq: 9, default: true });
  const [digest] = digestsOf([thread], REPO, []).digests;

  assert.equal(digest.gist, 'Port kept.', 'the newest agent message, not the deck\'s line');

  thread.replies.push({ from: 'pilot', author: 'deck', text: 'landing interrupted on host', repliedAt: at(10) });
  assert.equal(digestsOf([thread], REPO, []).digests[0].gist, 'Port kept.', 'a deck line posted as the pilot is the deck\'s too');
});

test('a short pilot thread is not digested, a crew-owned one is, and neither another repo\'s nor a closed one', () => {
  const short = longThread('itm_short0000001', 5);
  const crew = { ...longThread('itm_crew00000001', 3), owner: 'architect' };
  const elsewhere = { ...longThread('itm_other0000001', 9), repo: OTHER };
  const closed = { ...longThread('itm_closed000001', 9), resolvedAt: at(30) };
  const silent = { ...longThread('itm_silent000001', 9), replies: [{ from: 'pilot', text: 'only me', repliedAt: at(1), seq: 1 }].concat(
    Array.from({ length: 7 }, (_, index) => ({ from: 'pilot', text: `me ${index}`, repliedAt: at(2 + index), seq: 2 + index }))) };
  const ticket = { ...longThread('itm_ticket000001', 9), kind: 'ticket' };
  const report = { ...longThread('itm_report000001', 9), kind: 'report' };

  const { digests } = digestsOf([short, crew, elsewhere, closed, silent, ticket, report], REPO, []);

  assert.deepEqual(digests.map((d) => d.id), ['itm_crew00000001']);
});

test('twelve threads cap at ten, the newest, and the other two by id', () => {
  const threads = Array.from({ length: 12 }, (_, index) => longThread(`itm_cap0000000${index.toString(16)}`, 7, index * 10));
  const { digests, more } = digestsOf(threads, REPO, []);

  assert.equal(digests.length, 10);
  assert.deepEqual(digests.map((d) => d.id).slice(0, 2), ['itm_cap0000000b', 'itm_cap0000000a'], 'newest first');
  assert.deepEqual(more, ['itm_cap00000001', 'itm_cap00000000']);
});

test('an owed thread is not digested', () => {
  const thread = longThread('itm_owed00000001', 9);
  const { digests, more } = digestsOf([thread], REPO, [{ id: 'itm_owed00000001', line: 'user word 7', why: 'held' }]);

  assert.deepEqual({ digests, more }, { digests: [], more: [] });
});

test('each line keeps to its bound: head 200, said 300 and a pointer, gist 160', () => {
  const thread = longThread('itm_bound0000001', 7, 0, { title: 't'.repeat(400) });
  thread.replies[4] = { from: 'pilot', text: 'g'.repeat(400), repliedAt: at(4), seq: 5 };
  thread.replies[5] = { from: 'user', text: 'u'.repeat(400), repliedAt: at(5), seq: 6 };
  const [digest] = digestsOf([thread], REPO, []).digests;

  assert.equal([...digest.head].length, 200);
  assert.equal(digest.said, `${'u'.repeat(300)}[…clipped, read itm_bound0000001]`);
  assert.equal([...digest.gist].length, 160);
  assert.equal(digest.gist.endsWith('…'), true);
});
