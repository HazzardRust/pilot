/** `deck/sqlite.mjs` (deck-in-memory spec 11): a database opens on Node 22.13 without noise, with the deck's settings. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { openDatabase } from '../sqlite.mjs';

const MODULE = new URL('../sqlite.mjs', import.meta.url).href;

const tempFile = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-sqlite-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, 'deck.db');
};

/** A fresh Node, since a warning fires once a process: opens a database, writes and reads a row, then runs `after`. */
const inChild = (t, after = '') => {
  const script = `
    import { openDatabase } from ${JSON.stringify(MODULE)};
    const db = openDatabase(process.argv[1]);
    db.exec("CREATE TABLE t (v TEXT); INSERT INTO t VALUES ('row')");
    process.stdout.write(db.prepare('SELECT v FROM t').get().v);
    db.close();
    ${after}`;
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', script, tempFile(t)], { encoding: 'utf8' });
  assert.equal(child.status, 0, child.stderr);
  assert.equal(child.stdout, 'row');
  return child.stderr;
};

test('opening the database prints nothing', (t) => {
  assert.equal(inChild(t), '');
});

test('other warnings still print', (t) => {
  const stderr = inChild(t, "process.emitWarning('a later one'); process.emitWarning('a later experiment', 'ExperimentalWarning');");
  assert.match(stderr, /Warning: a later one/);
  assert.match(stderr, /ExperimentalWarning: a later experiment/);
});

test("a database opens with the deck's settings, and read-only refuses a write", (t) => {
  const file = tempFile(t);
  const settings = (db) => ['journal_mode', 'synchronous', 'busy_timeout'].map((name) => Object.values(db.prepare(`PRAGMA ${name}`).get())[0]);

  const writer = openDatabase(file);
  assert.deepEqual(settings(writer), ['wal', 2, 2000]); // 2 is FULL
  writer.exec('CREATE TABLE t (v TEXT)');
  const reader = openDatabase(file, { readOnly: true });
  assert.deepEqual(settings(reader), ['wal', 2, 2000]);
  assert.throws(() => reader.exec("INSERT INTO t VALUES ('no')"), /readonly/);
  // Closed here: an `after` hook would run once the folder is being removed, which Windows refuses.
  reader.close();
  writer.close();
});
