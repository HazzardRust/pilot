/** `deck/store-takeover.mjs` (deck-in-memory spec 6, 14; L5-L7): a real `deck.json` moves into the database, and nothing on the way loses it. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { draftOf, settle } from '../deck-draft.mjs';
import { localDay } from '../store-recovery.mjs';
import { closeStore, loadTree, saveTree } from '../store-rows.mjs';
import { openOrRecover, takeOver } from '../store-takeover.mjs';
import { asFile, tempDeck } from '../testUtils.mjs';
import { playWrites, portable } from './fixtures/deck-writes.mjs';

const RECORDED = JSON.parse(fs.readFileSync(new URL('./fixtures/deck-writes.json', import.meta.url), 'utf8'));
// Recorded before a post stored its default agent; the replayed posts store one.
for (const item of RECORDED.stored.items) if (['ticket', 'question', 'report'].includes(item.kind)) item.defaultAgent = 'pilot';

/** A store directory whose `deck.json` is a real deck, the one the recorded writes leave. */
const aRealStore = (t) => {
  const dir = tempDeck(t);
  playWrites(t);
  t.mock.timers.reset();
  asFile();
  return dir;
};

const read = (dir, name) => fs.readFileSync(path.join(dir, name), 'utf8');
/** What the next start serves: nothing of this process's is still open. */
const nextStart = (dir) => {
  closeStore(dir);
  return loadTree(openOrRecover(dir));
};
const filesLike = (dir, start) => fs.readdirSync(dir).filter((name) => name.startsWith(start)).sort();

/** One more thread than `dir`'s database holds, saved there. */
const postTo = (dir, title) => {
  const rows = openOrRecover(dir);
  const before = loadTree(rows);
  const draft = draftOf(before);
  draft.items.push({ id: `itm_${title}`, kind: 'question', title, replies: [] });
  saveTree(rows, before, settle(draft));
};

test('a real deck.json moves into the database, and its bytes are kept', (t) => {
  const dir = aRealStore(t);
  const bytes = read(dir, 'deck.json');

  takeOver(dir);

  assert.deepEqual(JSON.parse(read(dir, 'deck.json')), { version: 5, store: 'deck.db', decks: JSON.parse(bytes).decks });
  assert.equal(read(dir, `deck.v4-${localDay()}.json`), bytes);
  assert.deepEqual(portable(nextStart(dir)), RECORDED);
  assert.deepEqual(filesLike(dir, 'deck.db.'), [], 'nothing half made is left');
});

// The mode asked for, so it is checked on win32 too; hooks/test/private-store.test.js reads it back where there are modes.
test('the kept copy and the database being built are each made 0600 before anything is in them', (t) => {
  const dir = aRealStore(t);
  const write = t.mock.method(fs, 'writeFileSync');

  takeOver(dir);

  const made = (name) => write.mock.calls.map((call) => call.arguments).filter(([file]) => name.test(path.basename(String(file)))).map(([, data, options]) => [data.length === 0, options?.mode]);
  assert.deepEqual(made(/^deck\.v4-.*\.tmp$/), [[false, 0o600]]);
  assert.deepEqual(made(/^deck\.db\.new$/), [[true, 0o600]], 'made empty, before SQLite opens it');
});

const STEPS = ['kept', 'built', 'renamed', 'marked'];
test('a kill in the take-over loses nothing', async (t) => {
  for (const killedAfter of STEPS) {
    await t.test(`after ${killedAfter}`, (t) => {
      const dir = aRealStore(t);
      const reached = [];
      const kill = (step) => {
        reached.push(step);
        if (step === killedAfter) throw new Error('killed');
      };

      assert.throws(() => takeOver(dir, kill), /killed/);

      assert.deepEqual(reached, STEPS.slice(0, STEPS.indexOf(killedAfter) + 1));
      assert.deepEqual(portable(nextStart(dir)), RECORDED);
      assert.equal(JSON.parse(read(dir, 'deck.json')).version, 5);
      assert.deepEqual(portable(nextStart(dir)), RECORDED, 'and the start after it');
    });
  }
});

const HOLDER = fileURLToPath(new URL('./fixtures/take-over-holder.mjs', import.meta.url));
test('two processes taking over one deck.json take turns, and a killed one holds up nobody', { timeout: 60_000 }, async (t) => {
  for (const end of ['finishes', 'killed']) {
    await t.test(`the first ${end}`, async (t) => {
      const dir = aRealStore(t);
      const first = spawn(process.execPath, [HOLDER, dir, end], { stdio: ['ignore', 'ignore', 'inherit'] });
      const over = once(first, 'exit');
      t.after(() => first.kill('SIGKILL'));
      while (!fs.existsSync(path.join(dir, 'held'))) {
        assert.equal(first.exitCode, null, 'the first is still in its take-over');
        await sleep(10);
      }

      fs.writeFileSync(path.join(dir, 'arrived'), '');
      openOrRecover(dir);
      const waited = fs.existsSync(path.join(dir, 'leaving'));
      postTo(dir, 'acknowledged');
      closeStore(dir);
      const [code] = await over;

      assert.ok(nextStart(dir).items.some((item) => item.title === 'acknowledged'), 'the save the second made is kept');
      assert.ok(waited, 'the second waited for the first');
      if (end === 'finishes') assert.equal(code, 0);
      assert.deepEqual(filesLike(dir, 'deck.db.'), [], 'the deck was moved once, and nothing half made is left');
    });
  }
});

test('a real deck.json beside a database wins', (t) => {
  const dir = aRealStore(t);
  const original = read(dir, 'deck.json');
  takeOver(dir);
  postTo(dir, 'only-in-the-database');
  closeStore(dir);
  fs.writeFileSync(path.join(dir, 'deck.json'), original);

  assert.deepEqual(portable(nextStart(dir)), RECORDED);

  const aside = `deck.db.replaced-${localDay()}`;
  assert.deepEqual(filesLike(dir, 'deck.db.'), [aside]);
  closeStore(dir);
  const kept = path.join(dir, 'kept');
  fs.mkdirSync(kept);
  fs.renameSync(path.join(dir, aside), path.join(kept, 'deck.db'));
  fs.copyFileSync(path.join(dir, 'deck.json'), path.join(kept, 'deck.json'));
  const { items } = loadTree(openOrRecover(kept));
  closeStore(kept);
  assert.ok(items.some((item) => item.title === 'only-in-the-database'));
});

/** The tickets in hand and the landings in flight, by thread id. */
const machineState = ({ items }) => ({
  live: items.filter((item) => item.live).map((item) => item.id),
  landings: Object.fromEntries(items.filter((item) => item.landing?.pid).map((item) => [item.id, item.landing.pid])),
});
const IN_FILE = { live: ['itm_000000000005'], landings: { itm_000000000005: 4242 } };

test('the live tickets and landing pids are the replaced database\'s, and machine.json\'s where there is none', async (t) => {
  const IN_DATABASE = { live: ['itm_000000000007'], landings: { itm_000000000005: 5151 } };
  /** A real `deck.json` put back beside a database that moved on; `machine.json` still says what it did before. */
  const aReplacedStore = (t) => {
    const dir = aRealStore(t);
    const original = read(dir, 'deck.json');
    const rows = openOrRecover(dir);
    const before = loadTree(rows);
    assert.deepEqual(machineState(before), IN_FILE);
    const draft = draftOf(before);
    const [one, two] = ['itm_000000000005', 'itm_000000000007'].map((id) => draft.items.find((item) => item.id === id));
    delete one.live;
    one.landing.pid = 5151;
    two.live = true;
    saveTree(rows, before, settle(draft));
    closeStore(dir);
    fs.writeFileSync(path.join(dir, 'deck.json'), original);
    return dir;
  };

  for (const killedAfter of [null, ...STEPS]) {
    await t.test(killedAfter ? `killed after ${killedAfter}` : 'taken over at once', (t) => {
      const dir = aReplacedStore(t);
      if (killedAfter) assert.throws(() => takeOver(dir, (step) => { if (step === killedAfter) throw new Error('killed'); }), /killed/);
      assert.deepEqual(machineState(nextStart(dir)), IN_DATABASE);
    });
  }
  await t.test('no database', (t) => {
    const dir = aReplacedStore(t);
    fs.rmSync(path.join(dir, 'deck.db'));
    assert.deepEqual(machineState(nextStart(dir)), IN_FILE);
  });
});

test('a database replaced twice in a day is kept twice', (t) => {
  const dir = aRealStore(t);
  const original = read(dir, 'deck.json');
  for (let n = 0; n < 3; n += 1) {
    fs.writeFileSync(path.join(dir, 'deck.json'), original);
    nextStart(dir);
  }
  assert.deepEqual(filesLike(dir, 'deck.db.'), [`deck.db.replaced-${localDay()}`, `deck.db.replaced-${localDay()}-2`]);
});

test('a log a killed deck left never reaches the new database', (t) => {
  const dir = aRealStore(t);
  takeOver(dir);
  postTo(dir, 'in-the-log');
  const log = fs.readFileSync(path.join(dir, 'deck.db-wal'));
  closeStore(dir);
  fs.copyFileSync(path.join(dir, `deck.v4-${localDay()}.json`), path.join(dir, 'deck.json'));
  fs.rmSync(path.join(dir, 'deck.db'));
  fs.writeFileSync(path.join(dir, 'deck.db-wal'), log);

  assert.deepEqual(portable(nextStart(dir)), RECORDED);
});

test('a missing or broken deck.json beside a database leaves its threads served', async (t) => {
  for (const [name, text] of [['missing', null], ['broken', '{"version": 5, "sto']]) {
    await t.test(name, (t) => {
      const dir = aRealStore(t);
      takeOver(dir);
      const file = path.join(dir, 'deck.json');
      if (text === null) fs.rmSync(file);
      else fs.writeFileSync(file, text);

      assert.deepEqual(portable(nextStart(dir)), RECORDED);
      assert.equal(JSON.parse(read(dir, 'deck.json')).store, 'deck.db');
      assert.deepEqual(filesLike(dir, 'deck.db.'), []);
    });
  }
});

test('an empty directory starts an empty deck', (t) => {
  const dir = tempDeck(t);
  assert.deepEqual(nextStart(dir).items, []);
  assert.equal(JSON.parse(read(dir, 'deck.json')).version, 5);
  assert.deepEqual(filesLike(dir, 'deck.v'), []);
});

test('a marker whose database is gone is refused, and nothing is made in its place', (t) => {
  const dir = aRealStore(t);
  takeOver(dir);
  closeStore(dir);
  fs.rmSync(path.join(dir, 'deck.db'));
  assert.throws(() => openOrRecover(dir), /deck\.db/);
  assert.equal(fs.existsSync(path.join(dir, 'deck.db')), false);
});

test('a newer deck.json is refused and left as it is', (t) => {
  const dir = aRealStore(t);
  const file = path.join(dir, 'deck.json');
  fs.writeFileSync(file, '{"version":6,"items":[]}');
  assert.throws(() => openOrRecover(dir), /is version 6/);
  assert.equal(read(dir, 'deck.json'), '{"version":6,"items":[]}');
});
