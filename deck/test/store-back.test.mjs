/** `deck/store-back.mjs` (deck-in-memory spec 6, 7; L5, A1, A4): the database back in a `deck.json`, by hand and once an hour. */
import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import diagnostics from 'node:diagnostics_channel';
import fs from 'node:fs';
import path from 'node:path';

import { startBackups } from '../backups.mjs';
import { backUpStore, writeBack } from '../store-back.mjs';
import { readMachine, writeMachine } from '../machine.mjs';
import { localDay } from '../store-recovery.mjs';
import { closeStore, loadTree } from '../store-rows.mjs';
import { deckSnapshot, snapshotParses, storeKey } from '../store-snapshot.mjs';
import { openOrRecover } from '../store-takeover.mjs';
import { addReply, postItem } from '../store.mjs';
import { tempDeck } from '../testUtils.mjs';
import { playWrites } from './fixtures/deck-writes.mjs';

const read = (dir, name) => fs.readFileSync(path.join(dir, name), 'utf8');
/** What the next start serves: nothing of this process's is still open. */
const nextStart = (dir) => {
  closeStore(dir);
  return loadTree(openOrRecover(dir));
};
/** A store in use that holds the recorded writes: one ticket in hand, one landing with a pid. */
const aStore = (t) => {
  const dir = tempDeck(t);
  playWrites(t);
  t.mock.timers.reset();
  return dir;
};

test('the way back and in again changes nothing', (t) => {
  const dir = aStore(t);
  const before = nextStart(dir);
  assert.deepEqual(before.items.filter((item) => item.live).map((item) => item.id), ['itm_000000000005']);
  assert.equal(before.items.find((item) => item.id === 'itm_000000000005').landing.pid, 4242);

  assert.deepEqual(writeBack(dir), { file: path.join(dir, 'deck.json') });
  assert.equal(JSON.parse(read(dir, 'deck.json')).version, 4);
  assert.deepEqual(fs.readdirSync(dir).filter((name) => name.startsWith('deck.db')), [`deck.db.replaced-${localDay()}`]);
  assert.deepEqual(nextStart(dir), before);

  const { id } = postItem({ kind: 'question', title: 'Twenty more', body: 'A or B', repo: 'D:/work/pilot', author: '' });
  for (let n = 0; n < 20; n += 1) addReply(id, `reply ${n}`);
  const after = nextStart(dir);
  assert.equal(after.items.find((item) => item.id === id).replies.length, 20);
  writeBack(dir);
  assert.deepEqual(nextStart(dir), after);
});

test('machine state the database no longer holds is not left in machine.json', (t) => {
  const dir = aStore(t);
  const own = { roots: { 'drive-q': 'Q:\\' }, sessions: {}, live: [], landingPids: {}, coPilots: { old: {} }, switches: { old: {} }, later: 1 };
  fs.writeFileSync(path.join(dir, 'machine.json'), JSON.stringify(own));
  nextStart(dir);
  writeBack(dir);
  const machine = JSON.parse(read(dir, 'machine.json'));
  assert.deepEqual([machine.roots, machine.later, machine.live], [own.roots, 1, ['itm_000000000005']]);
  assert.equal(machine.coPilots?.old ?? machine.switches?.old, undefined);
});

test('a directory with no store is refused, and none is made', (t) => {
  const dir = tempDeck(t);
  assert.throws(() => writeBack(dir), { name: 'DeckRefusal', message: /holds no store/ });
  assert.deepEqual(fs.readdirSync(dir).filter((name) => /^deck\.(json|db)/.test(name)), []);
});

const HOUR = 3_600_000;
/** Resolves once `ok()` holds; the clock the backups run by is mocked, this one is not. */
const until = async (ok) => {
  for (const end = performance.now() + 20_000; !ok(); await new Promise((resolve) => setImmediate(resolve))) {
    assert.ok(performance.now() < end, `never came: ${ok}`);
  }
};

test('the backup follows the changes', async (t) => {
  const dir = aStore(t);
  const { id } = postItem({ kind: 'question', title: 'Backed up', body: 'A or B', repo: 'D:/work/pilot', author: '' });
  const backup = path.join(dir, 'deck.json.bak');
  const backups = () => (fs.existsSync(backup) ? read(dir, 'deck.json.bak') : '');
  let started = 0;
  let live = 0;
  const count = ({ process: child }) => {
    started += 1;
    live += 1;
    child.once('close', () => { live -= 1; });
  };
  diagnostics.subscribe('child_process', count);
  t.after(() => diagnostics.unsubscribe('child_process', count));
  /** An hour on the clock, and every backup it began over. */
  const anHour = async () => {
    t.mock.timers.tick(HOUR);
    await new Promise((resolve) => setImmediate(resolve));
    await until(() => live === 0);
  };
  t.mock.timers.enable({ apis: ['setInterval'] });
  const stop = startBackups();
  t.after(stop);

  await until(() => started === 1 && live === 0);
  assert.ok(backups().includes('Backed up'));
  assert.deepEqual(JSON.parse(read(dir, 'machine.json')).live, ['itm_000000000005']);

  await anHour();
  assert.equal(started, 1, 'a quiet hour writes none');

  addReply(id, 'a reply to back up');
  await anHour();
  assert.equal(started, 2);
  assert.ok(backups().includes('a reply to back up'));

  const logged = t.mock.method(console, 'error', () => {});
  addReply(id, 'one more');
  fs.rmSync(backup);
  fs.mkdirSync(backup); // nothing can be renamed over it
  await anHour();
  assert.match(logged.mock.calls.map((call) => call.arguments.join(' ')).join(), /the backup was not written/);
  fs.rmdirSync(backup);
  await anHour();
  assert.ok(backups().includes('one more'), 'a backup that failed is tried again, quiet hour or not');

  stop();
  addReply(id, 'after the stop');
  const ran = started;
  await anHour();
  assert.equal(started, ran);
});

test('a backup leaves the tree the deck holds as it is', (t) => {
  const dir = aStore(t);
  const [tree, key, parses] = [deckSnapshot(), storeKey(), snapshotParses()];
  backUpStore(dir);
  assert.equal(storeKey(), key);
  assert.equal(deckSnapshot(), tree);
  assert.equal(snapshotParses(), parses);

  writeMachine(dir, { ...readMachine(dir), roots: { 'drive-q': 'Q:\\' } });
  assert.notEqual(storeKey(), key, 'a root given by hand is still seen');
});
