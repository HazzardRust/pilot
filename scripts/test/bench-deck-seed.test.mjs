/**
 * deck-never-blocks S6 (spec 4; E20): what `bench-deck.mjs` seeds its store copy with, read back through the store. The
 * copy starts no landing and no lander, asks after no process of the user's, and has the two things that once froze it.
 */

import '../../deck/test/no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { KIND_GATE2, NOT_YET, SIGN_OFF, isOpen } from '../../deck/items.mjs';
import { landerDue } from '../../deck/landing-replies.mjs';
import { listItems, registerRun } from '../../deck/store.mjs';
import { readDeck, writeDeck } from '../../deck/store-core.mjs';
import { readLander, writeLander } from '../../deck/store-landers.mjs';
import { closeStore } from '../../deck/store-rows.mjs';
import { postStored } from '../../deck/testUtils.mjs';
import { seedCopy } from '../bench-deck.mjs';

const at = new Date().toISOString();
const lander = { pid: 4242, startedAt: at, lastMoveAt: at, moveless: 0 };

/** A store of its own in a temp folder, and a repository's path under it. */
function aStore(t) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'bench-seed-')));
  t.after(() => {
    closeStore(path.join(dir, 'store'));
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });
  process.env.PILOT_DECK_DIR = path.join(dir, 'store');
  return (name) => path.join(dir, name);
}

const aGate2 = (repo, choice, landing) =>
  postStored({ kind: KIND_GATE2, title: 'Gate 2', body: 'Walk it.', repo, options: [SIGN_OFF, NOT_YET], replies: choice ? [{ from: 'user', text: choice, repliedAt: at }] : [], landing });

test('the bench starts no lander', (t) => {
  const under = aStore(t);
  const [repo, other] = [under('repo'), under('other')];
  const signed = aGate2(repo, SIGN_OFF);
  const landing = aGate2(other, SIGN_OFF, { state: 'running', startedAt: at, pid: process.pid });
  const landed = aGate2(other, undefined, { state: 'landed', at, line: 'landed' });
  const unsigned = aGate2(repo, NOT_YET);
  registerRun({ repo, pid: process.pid, session: 'the-users-own' });
  // The user's own lander: a stale record of it in the copy would have the bench's daemon kill it.
  writeLander(other, { ...lander, pid: process.pid });
  assert.deepEqual([landerDue(listItems(), repo), landerDue(listItems(), other)], [[signed.id], [landing.id]], 'the store owes two landers');

  writeDeck(seedCopy(readDeck(), { runPid: 777, lander }));

  const items = listItems();
  assert.deepEqual(items.filter((item) => item.landing !== undefined), []);
  assert.deepEqual([landerDue(items, repo), landerDue(items, other)], [[], []]);
  assert.deepEqual(items.filter(isOpen).map((item) => item.id).filter((id) => [signed, landing, landed, unsigned].some((gate) => gate.id === id)), [landed.id, unsigned.id], 'only a signed gate2 is closed');
  const { runs, landers } = readDeck();
  assert.deepEqual(runs.filter((run) => run.pid !== undefined || run.session !== undefined).map((run) => run.pid), [777], 'one run to judge, and no process of the user\'s');
  assert.equal(Object.keys(landers).length, 1);
  assert.deepEqual(readLander(repo), lander, 'under a repository with a gate2, the only kind the tick asks about');
});

test('a store with no gate2 is refused, since no tick would ask after its lander', (t) => {
  aStore(t);
  assert.throws(() => seedCopy(readDeck(), { runPid: 777, lander }), /holds no gate2/);
  assert.deepEqual(seedCopy(readDeck()).items, [], 'the benches that seed neither take any store');
});
