/**
 * archive-speed S3: the view worker keeps archive rows between opens (spec 6; L2, L6).
 *
 * Every test takes its own store directory. Items are written by `postStored`, month files by `archiveOld`.
 */

import './no-open.mjs';

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { postStored, tempDeck } from '../testUtils.mjs';

const { archiveOld, listItems } = await import('../store.mjs');
const { archiveKinds } = await import('../archive.mjs');
const { archiveSource } = await import('../archive-cache.mjs');
const { default: jsonLines } = await import('../archive-kinds/json-lines.mjs');

const REPO = 'D:/work/alpha';
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const ago = (ms) => new Date(Date.now() - ms).toISOString();

/** A store with one settled thread in a month file and one closed ticket in deck.json. */
function store(t) {
  tempDeck(t);
  const dir = process.env.PILOT_DECK_DIR;
  const old = postStored({ kind: 'question', title: 'an old question', body: 'b', repo: REPO, postedAt: ago(41 * DAY), resolvedAt: ago(40 * DAY) });
  archiveOld();
  const live = postStored({ kind: 'ticket', title: 'a closed ticket', body: 'b', repo: REPO, state: 'green', resolvedAt: ago(HOUR) });
  listItems();
  return { dir, old, live };
}

/** Each kind's `rowsOf` counted for the length of the test. */
function countBuilds(t) {
  const built = [];
  for (const kind of archiveKinds()) {
    const rowsOf = kind.rowsOf;
    kind.rowsOf = (source) => {
      built.push(kind.kind);
      return rowsOf(source);
    };
    t.after(() => {
      kind.rowsOf = rowsOf;
    });
  }
  return built;
}

const rowOf = (source, kind, id) => source.rows.find((row) => row.kind === kind && row.id === id);

test('an unchanged store rebuilds nothing', (t) => {
  const { dir, old, live } = store(t);
  const first = archiveSource(dir);
  assert.ok(rowOf(first, 'thread', old.id) && rowOf(first, 'tickets', live.id), 'the fixture has a month row and a live row');
  const built = countBuilds(t);

  const second = archiveSource(dir);

  assert.deepEqual(built, [], 'no kind built its rows again');
  assert.equal(second.rows.length, first.rows.length);
  second.rows.forEach((row, index) => assert.equal(row, first.rows[index], `row ${index} is the same object`));
  assert.equal(second.byId.get(live.id), rowOf(first, 'tickets', live.id));
  assert.ok(second.items.some((item) => item.id === old.id) && second.items.some((item) => item.id === live.id));
});

test('a changed deck.json rebuilds only its kinds', (t) => {
  const { dir, old, live } = store(t);
  const first = archiveSource(dir);
  const chat = postStored({ kind: 'chat', title: 'a closed chat', body: 'hello', repo: REPO, resolvedAt: ago(HOUR) });
  const built = countBuilds(t);

  const second = archiveSource(dir);

  assert.equal(rowOf(second, 'thread', old.id), rowOf(first, 'thread', old.id), 'the month row is the same object');
  assert.notEqual(rowOf(second, 'tickets', live.id), rowOf(first, 'tickets', live.id), 'the live row is built again');
  assert.deepEqual(rowOf(second, 'tickets', live.id), rowOf(first, 'tickets', live.id));
  assert.ok(rowOf(second, 'thread', chat.id), 'the new item is a row: no stale rows');
  assert.ok(!built.includes('usage') && !built.includes('memory') && !built.includes('audit-file'), `only deck.json's kinds: ${built}`);

  // A month file that moves is read again.
  const older = postStored({ kind: 'chat', title: 'an older chat', body: 'b', repo: REPO, postedAt: ago(42 * DAY), resolvedAt: ago(41 * DAY) });
  archiveOld();
  const third = archiveSource(dir);
  assert.ok(rowOf(third, 'thread', older.id), 'the moved item reads from its month file');
  assert.equal(third.rows.filter((row) => row.id === older.id).length, 1, 'once');
});

test('the store is untouched', (t) => {
  const { dir } = store(t);
  fs.writeFileSync(path.join(dir, 'usage.jsonl'), `${JSON.stringify({ at: ago(HOUR) })}\n`);
  const snapshot = () => {
    const seen = {};
    for (const name of fs.readdirSync(dir, { recursive: true })) {
      const stat = fs.statSync(path.join(dir, name));
      seen[name] = `${stat.size}:${stat.mtimeMs}`;
    }
    return seen;
  };
  const before = snapshot();

  archiveSource(dir);
  archiveSource(dir);

  assert.deepEqual(snapshot(), before);
});

/** A temp JSON-lines file of `count` lines, each `{"n":i}`. */
function linesFile(t, count) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-lines-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'lines.jsonl');
  fs.writeFileSync(file, Array.from({ length: count }, (_, n) => `{"n":${n}}\n`).join(''));
  return file;
}

/** JSON.parse calls made by `fn`. */
function parses(t, fn) {
  const parse = JSON.parse;
  let calls = 0;
  JSON.parse = (...args) => {
    calls += 1;
    return parse(...args);
  };
  t.after(() => {
    JSON.parse = parse;
  });
  try {
    return { result: fn(), calls };
  } finally {
    JSON.parse = parse;
  }
}

test('an append parses only the new lines', (t) => {
  const file = linesFile(t, 10_000);
  assert.equal(jsonLines(file).length, 10_001, 'ten thousand lines and the empty tail');

  fs.appendFileSync(file, '{"n":10000}\n');
  const grown = parses(t, () => jsonLines(file));

  assert.equal(grown.calls, 1);
  assert.equal(grown.result.length, 10_002);
  assert.deepEqual(grown.result.slice(-3), [{ n: 9999 }, { n: 10000 }, null]);

  fs.appendFileSync(file, '{"n":');
  assert.equal(jsonLines(file).at(-1), null, 'a torn tail is no entry');
  fs.appendFileSync(file, '10001}\n');
  assert.deepEqual(jsonLines(file).slice(-2), [{ n: 10001 }, null], 'the torn line once ended is one');

  fs.writeFileSync(file, '{"n":"a"}\n{"n":"b"}\n');
  const shrunk = parses(t, () => jsonLines(file));
  assert.deepEqual(shrunk.result, [{ n: 'a' }, { n: 'b' }, null], 'a truncated file is read whole');
  assert.equal(shrunk.calls, 2);
});

test('a file rewritten in place to a larger size is read whole', (t) => {
  const file = linesFile(t, 0);
  fs.writeFileSync(file, '{"a":1}\n{"a":2}\n');
  jsonLines(file);
  fs.writeFileSync(file, '{"b":1}\n{"b":2}\n{"b":3}\n');

  assert.deepEqual(jsonLines(file), [{ b: 1 }, { b: 2 }, { b: 3 }, null]);
});

test('a replaced file is read whole', (t) => {
  const file = linesFile(t, 3);
  jsonLines(file);
  const next = `${file}.next`;
  fs.writeFileSync(next, '{"r":1}\n{"r":2}\n{"r":3}\n{"r":4}\n');
  fs.renameSync(next, file);

  assert.deepEqual(jsonLines(file), [{ r: 1 }, { r: 2 }, { r: 3 }, { r: 4 }, null]);
});

test('a corrupt month file holds no rows and is named on stderr', (t) => {
  const { dir } = store(t);
  const before = archiveSource(dir).rows.length;
  fs.writeFileSync(path.join(dir, 'deck.archive-2025-01.json'), '{not json');
  const errors = t.mock.method(console, 'error', () => {});

  assert.equal(archiveSource(dir).rows.length, before);
  assert.ok(errors.mock.calls.some((call) => String(call.arguments[0]).includes('deck.archive-2025-01.json')), 'the file is named');
});

test('a JSON-lines file gone between its stat and its read gives []', (t) => {
  const file = linesFile(t, 3);
  t.mock.method(fs, 'openSync', () => {
    throw Object.assign(new Error('gone'), { code: 'ENOENT' });
  });

  assert.deepEqual(jsonLines(file), []);
});
