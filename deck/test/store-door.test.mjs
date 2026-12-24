/**
 * The store's one door (deck-in-memory S3): every command outside the store reads it through `store-text.mjs`, so
 * the file underneath can change without them. The first two tests scan the source; the lists name each file left,
 * with why, and an entry that no longer applies fails as an unlisted reader does.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { storeBytes, storeText, textKey } from '../store-text.mjs';
import { storeDir } from '../store-dir.mjs';
import { addReply, listItems, postItem } from '../store.mjs';
import { tempDeck } from '../testUtils.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

/** Files with a line that reads the store file itself. */
const READS_THE_STORE = {
  'deck/store-restore.mjs': 'swaps the file and its backup by hand; S6',
  'deck/store-takeover.mjs': 'tells the marker from a deck to take over',
  'deck/store-text.mjs': 'the door',
  'deck/test/archive-page.test.mjs': 'copies a deck.json that holds the deck as its backup',
  'deck/test/store-back.test.mjs': 'the version of the deck.json written back',
  'deck/test/store-export.test.mjs': 'the bytes a refused export leaves alone',
  'deck/test/store-recovery.test.mjs': 'the bytes of a corrupt store and its backup; S6',
  'deck/test/store-restore.test.mjs': 'the bytes the restore swaps; S6',
  'deck/test/store-takeover.test.mjs': 'the bytes a take-over keeps, and the marker it leaves',
  'deck/test/store-upgrade.test.mjs': 'the bytes of an older version, which a read leaves alone',
  'deck/test/store-v3.test.mjs': 'the version of the marker, which an older plugin refuses',
  'scripts/bench-deck.mjs': 'copies a store and counts its reads; S1',
  'scripts/measure-wording.mjs': 'asks the door for a store, and reads a backup under any other file name',
};

/** Files that name the store file and read files at all: the ones above outside the tests, and these. */
const NAMES_THE_STORE = {
  'deck/archive-cache.mjs': "holds a kind that names it by `textKey`, and stats the other files",
  'deck/machine.mjs': 'reads machine.json; names the store for the gate guard',
  'deck/scratch.mjs': "reads a bundle's bytes, a run record and its own registry",
  'deck/store-bundle.mjs': 'reads the other files a bundle carries',
  'deck/store-core.mjs': 'names it in its messages, and reads through the tree',
  'deck/store-move.mjs': 'reads the bundle it imports',
  'deck/store-rows.mjs': 'names it for the gate guard, and stats deck.db to notice one put in its place',
  'deck/store-tree.mjs': 'stats it and reads the roots in machine.json, to notice one put there by hand',
  'scripts/bench-replay.mjs': 'copies the store it is given, grown, into a scratch deck; S1',
  'scripts/gate.mjs': 'stats the home store to prove the suite left it alone; it never reads what it holds',
  'scripts/media-bench.mjs': "writes its scratch copy's store, and copies the machine file and the month archives",
};

const STORE = String.raw`\bstoreFile\(\)|(['"\`])(?:[^'"\`\n]*\/)?deck\.json\1`;
const READ = String.raw`\b(?:read|readFile|readFileSync|readDeckFile|stat|statSync|lstatSync|open|openSync|copyFile|copyFileSync|createReadStream)\(`;

const withoutComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

/** Every source file under the four directories, by its path from the root, with its comments dropped. */
const sources = () => ['bin', 'deck', 'hooks', 'scripts'].flatMap((top) =>
  fs.readdirSync(path.join(ROOT, top), { recursive: true })
    .map((name) => `${top}/${name.replaceAll('\\', '/')}`)
    .filter((name) => /\.[cm]?js$/.test(name) && !name.includes('node_modules/') && name !== 'deck/test/store-door.test.mjs')
    .map((name) => ({ name, text: withoutComments(fs.readFileSync(path.join(ROOT, name), 'utf8')) })));

/**
 * Whether a line of `text` reads the store file: the line names it, or a variable whose own line does, a list too.
 * A name handed to a function that reads is not followed; the test below lists every such file outside the tests.
 */
function readsStore(text) {
  const [read, store] = [new RegExp(READ), new RegExp(STORE)];
  const lines = text.split('\n');
  const names = lines.filter((line) => store.test(line) && !read.test(line)).flatMap((line) => /\b(?:const|let)\s+(\w+)\s*=/.exec(line)?.[1] ?? []);
  const named = new RegExp([STORE, ...names.map((name) => String.raw`\b${name}\b`)].join('|'));
  return lines.some((line) => read.test(line) && named.test(line));
}

test('no file reads the store file on its own', () => {
  const found = sources().filter(({ text }) => readsStore(text)).map(({ name }) => name);
  assert.deepEqual(found.sort(), Object.keys(READS_THE_STORE).sort());
});

test('a file that names the store file and reads files is a known one', () => {
  const found = sources()
    .filter(({ name, text }) => !name.includes('/test/') && new RegExp(STORE).test(text) && new RegExp(READ).test(text))
    .map(({ name }) => name);
  const own = Object.keys(READS_THE_STORE).filter((name) => !name.includes('/test/'));
  assert.deepEqual(found.sort(), [...own, ...Object.keys(NAMES_THE_STORE)].sort());
});

test('the archive notices a new reply', (t) => {
  tempDeck(t);
  const { id } = postItem({ kind: 'question', title: 'one', body: 'b', author: 'test' });
  const before = textKey(storeDir());
  listItems();
  assert.equal(textKey(storeDir()), before, 'a read leaves it');

  addReply(id, 'a new reply');

  assert.notEqual(textKey(storeDir()), before);
  assert.match(storeText(storeDir()), /a new reply/);
});

test('a missing store and an unreadable one read as null, and neither is written', (t) => {
  const dir = tempDeck(t);
  assert.deepEqual([storeText(dir), storeBytes(dir)], [null, 0]);
  const absent = textKey(dir);

  const file = path.join(dir, 'deck.json');
  fs.writeFileSync(file, '{ not json');
  assert.deepEqual([storeText(dir), storeBytes(dir)], [null, 10]);
  assert.notEqual(textKey(dir), absent);
  assert.deepEqual(fs.readdirSync(dir).filter((name) => name.startsWith('deck.json')), ['deck.json'], 'nothing set aside or recovered');
});
