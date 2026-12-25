/**
 * The store's backup and its recovery (deck-in-memory spec 7, A1; store-durability spec 2, 3). A database that is
 * missing or damaged is kept as `deck.db.corrupt-<date>[-n]` and `deck.json.bak` served in its place, with one line on
 * stderr; a `deck.json` that should hold the deck and is corrupt likewise. With no readable backup, or for a newer
 * version, it is refused and nothing changes.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { openDatabase } from '../sqlite.mjs';
import { backUpStore } from '../store-back.mjs';
import { recoverStore } from '../store-recovery.mjs';
import { closeStore, loadTree } from '../store-rows.mjs';
import { openOrRecover } from '../store-takeover.mjs';
import { listItems, postItem, storeDir, storeFile, takeTicket } from '../store.mjs';
import { asFile, shapedTicketBody, tempDeck } from '../testUtils.mjs';

const REPO = 'D:/work/pilot';
const post = (title) => postItem({ kind: 'question', title, body: 'A or B', repo: REPO, author: '' });
const read = (file) => fs.readFileSync(file);
const titles = () => listItems().map((item) => item.title);

function today() {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
}

/** Two posts in a deck.json that holds the deck, backed up between them; returns the bytes after the first. */
function twoPosts() {
  post('First');
  backUpStore(storeDir());
  const afterFirst = read(`${storeFile()}.bak`);
  post('Second');
  asFile();
  return afterFirst;
}

const quiet = (t) => t.mock.method(console, 'error', () => {});
const lines = (mocked) => mocked.mock.calls.map((call) => call.arguments.join(' '));

/** A deck in the database with a live ticket, backed up, and one post since; then nothing of this process's is open. */
function aBackedUpDatabase() {
  const { id } = postItem({ kind: 'ticket', title: 'In hand', body: shapedTicketBody(), repo: REPO });
  takeTicket(id);
  backUpStore(storeDir());
  post('Since the backup');
  closeStore(storeDir());
  return { dir: storeDir(), database: path.join(storeDir(), 'deck.db'), live: id };
}
const served = (dir) => loadTree(openOrRecover(dir));
/** The set-aside files in `dir`, less the log and index SQLite left beside one. */
const corruptIn = (dir) => fs.readdirSync(dir).filter((name) => name.includes('corrupt') && !/-(wal|shm)$/.test(name)).sort();

/** What a database can come to, each written over the file at `database`. */
const DAMAGE = {
  'pages overwritten': (database) => {
    const bytes = read(database);
    fs.writeFileSync(database, bytes.fill(0xa5, 4096));
  },
  'its header overwritten': (database) => fs.writeFileSync(database, read(database).fill(0, 0, 100)),
  'cut to nothing': (database) => fs.writeFileSync(database, ''),
  'one thread overwritten': (database) => {
    const bytes = read(database);
    const at = bytes.indexOf('"title":"In hand"');
    assert.ok(at > 0);
    fs.writeFileSync(database, bytes.fill('x', at, at + 8));
  },
};

test('a damaged database comes back from the backup', async (t) => {
  for (const [name, damage] of Object.entries(DAMAGE)) {
    await t.test(name, (t) => {
      tempDeck(t);
      const errors = quiet(t);
      const { dir, database, live } = aBackedUpDatabase();
      damage(database);
      const damaged = read(database);

      const { items } = served(dir);

      assert.deepEqual(items.map((item) => [item.title, item.live]), [['In hand', true]]);
      assert.equal(items[0].id, live);
      const aside = `${database}.corrupt-${today()}`;
      assert.deepEqual(read(aside), damaged, 'the damaged file is kept as it was');
      const said = lines(errors).filter((line) => line.includes(aside) && line.includes(`${storeFile()}.bak`));
      assert.equal(said.length, 1, lines(errors).join(' | '));
      closeStore(dir);
      assert.equal(served(dir).items.length, 1);
      assert.deepEqual(corruptIn(dir), [path.basename(aside)], 'the next start recovers nothing');
    });
  }
});

test('a missing database comes back from the backup, its marker whole or not', async (t) => {
  for (const [name, marker] of [['whole', null], ['broken', '{"version": 5, "sto']]) {
    await t.test(name, (t) => {
      tempDeck(t);
      quiet(t);
      const { dir, database } = aBackedUpDatabase();
      fs.rmSync(database);
      if (marker) fs.writeFileSync(storeFile(), marker);
      assert.deepEqual(served(dir).items.map((item) => item.title), ['In hand']);
    });
  }
});

test('a recovery stopped between any two of its steps is finished by the next start', async (t) => {
  for (const [name, stand] of [['its marker', null], ['nothing', (file) => fs.rmSync(file)], ['a broken file', (file) => fs.writeFileSync(file, '{"version": 5, "sto')]]) {
    await t.test(`beside ${name}`, (t) => {
      let stops = 0;
      for (let stopped = true; stopped;) {
        tempDeck(t);
        quiet(t);
        const { dir, database } = aBackedUpDatabase();
        DAMAGE['its header overwritten'](database);
        stand?.(storeFile());
        let left = stops;
        const { renameSync } = fs;
        const renames = t.mock.method(fs, 'renameSync', (...names) => {
          if (left === 0) throw new Error('stopped here');
          left -= 1;
          renameSync(...names);
        });
        try {
          openOrRecover(dir);
          stopped = false;
        } catch (err) {
          assert.equal(err.message, 'stopped here');
          stops += 1;
        }
        renames.mock.restore();
        closeStore(dir);
        assert.deepEqual(served(dir).items.map((item) => item.title), ['In hand'], `stopped at rename ${stops}`);
        closeStore(dir);
      }
      assert.ok(stops >= 4, `${stops} stops tried`);
    });
  }
});

test('a fresh deck keeps the backup of the one before it, and says where', (t) => {
  tempDeck(t);
  const errors = quiet(t);
  const { dir, database } = aBackedUpDatabase();
  const bak = read(`${storeFile()}.bak`);
  fs.rmSync(database);
  fs.rmSync(storeFile());
  assert.deepEqual(served(dir).items, [], 'both files moved away start a fresh deck');
  backUpStore(dir);
  const aside = `${storeFile()}.bak.replaced-${today()}`;
  assert.deepEqual(read(aside), bak);
  assert.equal(lines(errors).filter((line) => line.includes(aside)).length, 1);
});

test('a damaged database with no backup is refused, and nothing changes', async (t) => {
  for (const [name, damage] of Object.entries(DAMAGE)) {
    await t.test(name, (t) => {
      tempDeck(t);
      quiet(t);
      const { dir, database } = aBackedUpDatabase();
      damage(database);
      fs.writeFileSync(`${storeFile()}.bak`, '{"items": ');
      const was = [read(database), read(storeFile())];
      assert.throws(() => openOrRecover(dir), /deck\.db.*deck\.json\.bak/s);
      assert.deepEqual([read(database), read(storeFile())], was);
      assert.deepEqual(corruptIn(dir), []);
    });
  }
});

test('a database another program holds is not damaged: it is refused, never set aside', (t) => {
  tempDeck(t);
  quiet(t);
  const { dir, database } = aBackedUpDatabase();
  const bytes = read(database);
  const holder = openDatabase(database);
  holder.exec('PRAGMA locking_mode = EXCLUSIVE; BEGIN EXCLUSIVE');
  try {
    assert.throws(() => openOrRecover(dir), /database is locked/);
  } finally {
    holder.exec('ROLLBACK');
    holder.close();
  }
  assert.deepEqual(read(database), bytes);
  assert.deepEqual(corruptIn(dir), []);
  assert.equal(served(dir).items.length, 2);
});

test('the backup is the store as it stood when it was kept', (t) => {
  tempDeck(t);
  twoPosts();
  assert.deepEqual(JSON.parse(read(`${storeFile()}.bak`)).items.map((item) => item.title), ['First']);
});

test('a damaged database never becomes the backup', (t) => {
  tempDeck(t);
  const { dir, database } = aBackedUpDatabase();
  const good = read(`${storeFile()}.bak`);
  DAMAGE['one thread overwritten'](database);
  assert.throws(() => backUpStore(dir), /deck\.db/);
  assert.deepEqual(read(`${storeFile()}.bak`), good);
});

test('a database a real deck.json is about to replace is not backed up', (t) => {
  tempDeck(t);
  const { dir } = aBackedUpDatabase();
  const bak = read(`${storeFile()}.bak`);
  fs.writeFileSync(storeFile(), bak);
  assert.throws(() => backUpStore(dir), /deck\.json/);
  assert.deepEqual(read(`${storeFile()}.bak`), bak);
});

test('a corrupt store is set aside and the backup served', (t) => {
  tempDeck(t);
  const errors = quiet(t);
  twoPosts();
  const bad = Buffer.from('{"version":');
  fs.writeFileSync(storeFile(), bad);
  assert.deepEqual(titles(), ['First'], 'the next read serves the backup\'s items');
  const aside = `${storeFile()}.corrupt-${today()}`;
  assert.deepEqual(read(aside), bad, 'the corrupt bytes are kept byte-identical');
  const said = lines(errors).filter((line) => line.includes(aside) && line.includes(`${storeFile()}.bak`));
  assert.equal(said.length, 1, `one line names the set-aside file and the backup: ${lines(errors).join(' | ')}`);
  assert.deepEqual(titles(), ['First'], 'a second read serves the restored store without recovering again');
  assert.equal(lines(errors).length, 1);
});

test('a second corruption the same day does not overwrite the first', (t) => {
  tempDeck(t);
  quiet(t);
  twoPosts();
  const first = Buffer.from('truncated');
  const second = Buffer.from('[1, 2, 3]');
  fs.writeFileSync(storeFile(), first);
  listItems();
  fs.writeFileSync(storeFile(), second);
  assert.deepEqual(titles(), ['First']);
  assert.deepEqual(read(`${storeFile()}.corrupt-${today()}`), first, 'the first set-aside file is kept');
  assert.deepEqual(read(`${storeFile()}.corrupt-${today()}-2`), second, 'the second goes to -2');
});

test('a store on a filesystem without hard links is still set aside by copy', (t) => {
  tempDeck(t);
  quiet(t);
  twoPosts();
  t.mock.method(fs, 'linkSync', () => {
    throw Object.assign(new Error('links not supported'), { code: 'EPERM' });
  });
  fs.writeFileSync(storeFile(), 'truncated');
  assert.deepEqual(titles(), ['First']);
  assert.equal(read(`${storeFile()}.corrupt-${today()}`).toString(), 'truncated');
  fs.writeFileSync(storeFile(), 'truncated again');
  assert.deepEqual(titles(), ['First']);
  assert.equal(read(`${storeFile()}.corrupt-${today()}`).toString(), 'truncated', 'the copy never overwrites one');
  assert.equal(read(`${storeFile()}.corrupt-${today()}-2`).toString(), 'truncated again');
});

test('no readable backup keeps today\'s refusal', (t) => {
  tempDeck(t);
  const errors = quiet(t);
  post('Only');
  asFile();
  fs.writeFileSync(storeFile(), 'truncated');
  assert.equal(recoverStore(storeFile(), 'is not readable JSON'), null, 'no .bak: nothing to recover from');
  assert.throws(() => listItems(), /is not readable JSON.*It has been left untouched; move it aside to start a fresh deck\./s);
  fs.writeFileSync(`${storeFile()}.bak`, '{"items": ');
  assert.throws(() => listItems(), /is not readable JSON/, 'a .bak that does not parse is no backup either');
  fs.writeFileSync(`${storeFile()}.bak`, '{"version": 3}');
  assert.throws(() => listItems(), /is not readable JSON/, 'nor is one that parses but is not a deck');
  assert.equal(read(storeFile()).toString(), 'truncated', 'the corrupt store is left untouched');
  assert.deepEqual(fs.readdirSync(storeFile().replace(/deck\.json$/, '')).filter((name) => name.includes('corrupt')), []);
  assert.equal(lines(errors).length, 0, 'nothing claims a recovery');
});

test('a store that is not a deck, versioned or not, is set aside and the backup served', (t) => {
  tempDeck(t);
  quiet(t);
  twoPosts();
  for (const [n, bad] of ['{"not":"a deck"}', '{"version":"3","items":[]}'].entries()) {
    fs.writeFileSync(storeFile(), bad);
    assert.deepEqual(titles(), ['First'], `${bad} recovers from .bak`);
    assert.equal(read(`${storeFile()}.corrupt-${today()}${n ? `-${n + 1}` : ''}`).toString(), bad, `${bad} is set aside as corrupt`);
  }
});

test('a newer version is not recovered', (t) => {
  tempDeck(t);
  quiet(t);
  twoPosts();
  const bak = read(`${storeFile()}.bak`);
  const newer = JSON.stringify({ version: 5, items: [] });
  fs.writeFileSync(storeFile(), newer);
  assert.throws(() => listItems(), /is version 5, and this deck reads version 4/);
  assert.equal(read(storeFile()).toString(), newer, 'the newer store stays where it is');
  assert.deepEqual(read(`${storeFile()}.bak`), bak, '.bak is untouched');
  assert.deepEqual(fs.readdirSync(storeFile().replace(/deck\.json$/, '')).filter((name) => name.includes('corrupt')), []);
});
