/**
 * A save that cannot be kept says so and loses nothing (deck-in-memory spec 4, 5, 13): two processes at once, a process
 * killed as it saves, a database another one holds, a full disk, and a store another one replaces. A power cut and a
 * failing disk are not covered.
 */
import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { openDatabase } from '../sqlite.mjs';
import { writeBack } from '../store-back.mjs';
import { readDeck, storeFile, writeDeck } from '../store-core.mjs';
import { emptyDeck } from '../store-file.mjs';
import { deckSnapshot } from '../store-snapshot.mjs';
import { DATABASE, closeStore, loadTree, openRows } from '../store-rows.mjs';
import { openOrRecover } from '../store-takeover.mjs';
import { addReply, postItem } from '../store.mjs';
import { asFile, deckOnAPort, tempDeck } from '../testUtils.mjs';

const WRITER = fileURLToPath(new URL('./fixtures/store-writer.mjs', import.meta.url));
const REFUSED = { name: 'StaleSave', status: 409, message: 'Not saved: the deck changed at the same moment. Try again.' };

const aThread = () => postItem({ kind: 'question', title: 'Which one?', body: 'Pick one.', repo: path.resolve('/work/a') }).id;
const repliesOf = (id) => deckSnapshot().items.find((item) => item.id === id).replies.map(({ text }) => text);

/** A writer process, ready to start: `said` holds the reply lines it has got out, `done` settles once it has ended. */
async function aWriter(t, thread, name, count) {
  const child = spawn(process.execPath, [WRITER, thread, name, String(count)], { stdio: ['pipe', 'pipe', 'inherit'] });
  t.after(() => child.kill('SIGKILL'));
  const said = [];
  const done = once(child, 'close');
  const lines = createInterface({ input: child.stdout });
  await once(lines, 'line');
  lines.on('line', (line) => said.push(line));
  return { child, lines, said, done, start: () => child.stdin.write('go\n') };
}

const kept = (said) => said.filter((line) => line.startsWith('+ ')).map((line) => line.slice(2));

test('two processes lose nothing', async (t) => {
  tempDeck(t);
  const thread = aThread();
  const writers = await Promise.all(['a', 'b'].map((name) => aWriter(t, thread, name, 200)));
  for (const { start } of writers) start();
  for (const { done } of writers) assert.deepEqual(await done, [0, null]);

  const said = writers.flatMap((writer) => writer.said);
  const acknowledged = kept(said);
  const stored = repliesOf(thread);
  t.diagnostic(`${said.length} writes, ${acknowledged.length} acknowledged, ${stored.length} stored`);
  assert.equal(said.length, 400);
  assert.deepEqual(stored.toSorted(), acknowledged.toSorted());
  assert.ok(acknowledged.length < 400, 'the two never met, so this run showed nothing');
});

/** Numbers from 0 to 1 that `seed` alone decides (mulberry32), so a round that fails can be run again. */
function randomFrom(seed) {
  let at = seed;
  return () => {
    at = (at + 0x6d2b79f5) | 0;
    let mixed = Math.imul(at ^ (at >>> 15), 1 | at);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

test('a kill loses no acknowledged reply', async (t) => {
  const dir = tempDeck(t);
  const thread = aThread();
  const seed = Number(process.env.STORE_SAFETY_SEED ?? Date.now() % 2 ** 31);
  const random = randomFrom(seed);
  t.diagnostic(`STORE_SAFETY_SEED=${seed}`);

  const acknowledged = [];
  for (let round = 0; round < 12; round += 1) {
    const { child, lines, said, done, start } = await aWriter(t, thread, `round${round}`, 1e6);
    const first = once(lines, 'line');
    start();
    await first;
    const wait = random() * 150;
    await new Promise((resolve) => { setTimeout(resolve, wait); });
    child.kill('SIGKILL');
    await done;
    assert.equal(child.signalCode, 'SIGKILL', 'it was killed, and had not ended by itself');

    acknowledged.push(...kept(said));
    const stored = repliesOf(thread);
    const extra = stored.filter((text) => !acknowledged.includes(text));
    t.diagnostic(`round ${round}: killed ${wait.toFixed(1)} ms in, ${said.length} acknowledged, ${extra.length} stored unacknowledged`);
    assert.deepEqual(acknowledged.filter((text) => !stored.includes(text)), [], `round ${round}, seed ${seed}`);
    assert.ok(extra.length <= 1, 'at most the one reply it was killed on is there unacknowledged');
    acknowledged.push(...extra);
    const db = openDatabase(path.join(dir, DATABASE), { readOnly: true });
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    db.close();
  }
});

const BUSY = { name: 'StaleSave', status: 409, message: 'Not saved: the deck was busy saving something else. Try again.' };

/** Holds the database of `dir` from another connection, past a wait made short; returns what lets it go. */
function holdDatabase(dir) {
  openRows(dir).db.exec('PRAGMA busy_timeout = 20');
  const other = openDatabase(path.join(dir, DATABASE));
  other.exec('BEGIN IMMEDIATE');
  return () => other.close();
}

/** What makes the next save on `dir` fail, by name: each returns what lets saves through again. */
const FAILURES = {
  'database is locked': { fail: holdDatabase, error: BUSY },
  'database or disk is full': {
    fail: (dir) => {
      const { db } = openRows(dir);
      db.exec(`PRAGMA max_page_count = ${db.prepare('PRAGMA page_count').get().page_count}`);
      return () => db.exec('PRAGMA max_page_count = 1000000');
    },
    error: { name: 'Error', message: 'database or disk is full' },
  },
};

test('a save that finds the database busy is answered 400 in plain words', async (t) => {
  const origin = await deckOnAPort(t);
  const thread = aThread();
  const mend = holdDatabase(process.env.PILOT_DECK_DIR);
  const answer = await fetch(`${origin}/reply`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', origin },
    redirect: 'manual',
    body: new URLSearchParams({ id: thread, text: 'held up' }),
  });
  mend();

  assert.equal(answer.status, 400);
  assert.ok((await answer.text()).startsWith(BUSY.message));
  assert.deepEqual(repliesOf(thread), []);
});

for (const [name, { fail, error }] of Object.entries(FAILURES)) {
  test(`a failed save changes nothing: ${name}`, (t) => {
    const dir = tempDeck(t);
    const thread = aThread();
    addReply(thread, 'kept');
    const before = deckSnapshot();
    const long = 'x'.repeat(60_000); // more than the pages the file has free

    const mend = fail(dir);
    assert.throws(() => addReply(thread, long), error);
    assert.equal(deckSnapshot(), before);
    mend();

    addReply(thread, long);
    assert.deepEqual(repliesOf(thread), ['kept', long], 'the same press goes in once it can');
    closeStore(dir);
    assert.deepEqual(loadTree(openRows(dir)), deckSnapshot(), 'and the database holds that and no more');
  });
}

test('an older draft is refused, and what was saved since stays', (t) => {
  tempDeck(t);
  const thread = aThread();
  const replyIn = (draft, text) => draft.items.find((item) => item.id === thread).replies.push({ from: 'user', text });
  const older = readDeck();
  addReply(thread, 'kept');
  replyIn(older, 'late');

  assert.throws(() => writeDeck(older), REFUSED);
  assert.throws(() => writeDeck(older), REFUSED, 'saved again as it is, it is still the older one');
  assert.deepEqual(repliesOf(thread), ['kept']);
});

test('a draft read from a deck.json is refused once another save has taken that file over', (t) => {
  tempDeck(t);
  fs.writeFileSync(storeFile(), JSON.stringify(emptyDeck()));
  const older = readDeck();
  const thread = aThread();
  addReply(thread, 'kept');
  older.seq = 9;

  assert.throws(() => writeDeck(older), REFUSED);
  assert.deepEqual(repliesOf(thread), ['kept']);
});

const HOLDER = fileURLToPath(new URL('./fixtures/take-over-holder.mjs', import.meta.url));
/** Whether `text` was acknowledged as a reply to `thread`; what refused it goes to `t`. */
const answered = (t, thread, text) => {
  try {
    addReply(thread, text);
    return true;
  } catch (err) {
    t.diagnostic(`refused: ${err.message}`);
    return false;
  }
};
/** The replies the next start of the deck in `dir` serves. */
const nextStart = (dir, thread) => {
  closeStore(dir);
  return loadTree(openOrRecover(dir)).items.find((item) => item.id === thread).replies.map(({ text }) => text);
};

for (const step of ['read', 'written']) {
  test(`a save made while another process writes the store back is served or refused: ${step}`, { timeout: 60_000 }, async (t) => {
    const dir = tempDeck(t);
    const thread = aThread();
    addReply(thread, 'before');
    const child = spawn(process.execPath, [HOLDER, dir, step], { stdio: 'ignore' });
    t.after(() => child.kill('SIGKILL'));
    const over = once(child, 'exit');
    while (!fs.existsSync(path.join(dir, 'held'))) {
      assert.equal(child.exitCode, null, 'the write-back is still at its step');
      await sleep(10);
    }

    fs.writeFileSync(path.join(dir, 'arrived'), '');
    const acknowledged = answered(t, thread, 'during');
    await over; // 1 on Windows, where a database this process holds open is not moved

    assert.deepEqual(nextStart(dir, thread), acknowledged ? ['before', 'during'] : ['before']);
    addReply(thread, 'after');
    assert.equal(nextStart(dir, thread).at(-1), 'after');
  });
}

test('a draft of a deck.json is refused when another one stands there by its turn', (t) => {
  const dir = tempDeck(t);
  const thread = aThread();
  asFile();
  const older = readDeck();
  older.seq = 9;
  // The first thing a save does on its way to its turn: here another process takes the store over, saves, and writes it back.
  const mkdir = t.mock.method(fs, 'mkdirSync', (...args) => {
    mkdir.mock.restore();
    addReply(thread, 'kept');
    writeBack(dir);
    return fs.mkdirSync(...args);
  });

  assert.throws(() => writeDeck(older), REFUSED);
  assert.deepEqual(nextStart(dir, thread), ['kept']);
});

const onPosix = { skip: process.platform === 'win32' && 'Windows moves no open file', timeout: 60_000 };

test('a database replaced while this process holds it is the one read and saved to', onPosix, async (t) => {
  const dir = tempDeck(t);
  const file = path.join(dir, DATABASE);
  const thread = aThread();
  closeStore(dir);
  fs.copyFileSync(file, path.join(dir, 'older.db')); // the same `user_version`
  for (let n = 0; n < 200; n += 1) addReply(thread, 'in the replaced one'); // so its revision is the higher one
  const older = readDeck();
  older.seq = 9;

  for (const end of ['-wal', '-shm']) fs.renameSync(file + end, path.join(dir, `aside${end}`));
  fs.renameSync(path.join(dir, 'older.db'), file);
  const { child, lines, said, done, start } = await aWriter(t, thread, 'other', 1e6);
  const first = once(lines, 'line');
  start();
  await first;
  child.kill('SIGKILL'); // its saves are in the log, which nothing has moved into the file
  await done;
  const others = repliesOf(thread);
  assert.deepEqual(others.slice(0, said.length), kept(said), 'read from the new file, its log still there');
  assert.ok(others.length < 200);

  assert.throws(() => writeDeck(older), REFUSED);
  addReply(thread, 'fresh');
  assert.deepEqual(nextStart(dir, thread), [...others, 'fresh']);
});

test('the deck numbers of a save never replace a deck.json written back since', onPosix, (t) => {
  const dir = tempDeck(t);
  const thread = aThread();
  addReply(thread, 'kept');
  fs.writeFileSync(path.join(dir, 'arrived'), '');
  const real = fs.writeFileSync;
  let other;
  t.mock.method(fs, 'writeFileSync', (file, ...rest) => {
    if (String(file).startsWith(`${storeFile()}.`)) { // the save is stored, its marker is next
      t.mock.restoreAll();
      other = spawnSync(process.execPath, [HOLDER, dir, 'read'], { encoding: 'utf8' });
    }
    return real(file, ...rest);
  });
  const draft = readDeck();
  draft.decks = { ...draft.decks, [path.resolve('/work/b')]: 2 };
  writeDeck(draft);

  assert.deepEqual(nextStart(dir, thread), ['kept']);
  assert.match(other.stderr, /database is locked/, 'the write-back came while the marker was being written');
});
