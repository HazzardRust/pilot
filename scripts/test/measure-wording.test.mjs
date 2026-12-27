/**
 * plain-words S6 (spec 7): a read-only count over a deck store, per kind. The fixture store is built from the two real
 * gate2 bodies checked in for S2 and one hand-written question; every expected number is counted by hand or by `wc`-style
 * whitespace splitting outside this code, never recomputed the way the counter does.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { storeText } from '../../deck/store-text.mjs';
import { wordingCounts } from '../measure-wording.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const fixture = (name) => fs.readFileSync(path.join(ROOT, 'deck', 'test', 'fixtures', name), 'utf8');
const cli = (...args) => spawnSync(process.execPath, ['scripts/measure-wording.mjs', ...args], { cwd: ROOT, encoding: 'utf8' });

/** 1 old gate2, 1 answer-first gate2, 1 question with a pilot reply, a user reply and a deck reply. */
const items = () => [
  { id: 'itm_old', kind: 'gate2', author: 'qa', body: fixture('gate2-old-body.md'), replies: [] },
  { id: 'itm_new', kind: 'gate2', author: 'pilot', body: fixture('gate2-plain-answer.md'), replies: [] },
  {
    id: 'itm_q',
    kind: 'question',
    body: 'Should the deck keep S6 in deck/foo.mjs? It is short.',
    replies: [
      { from: 'pilot', text: 'Yes, at 1a2b3c4d.' },
      { from: 'user', text: 'Why not itm_abc123 or S9 or A4 in deck/bar.mjs then, I asked?' },
      { from: 'deck', text: 'Landed 0123abcd on deck/baz.mjs at S7.' },
    ],
  },
];

test('counts per kind: gate2 answer-first 1 of 2 and jargon per 100 words matching the hand count', () => {
  const rows = wordingCounts(items(), ['qa']);
  const gate2 = rows.find((row) => row.kind === 'gate2');
  // Hand count: 19 jargon tokens in the old body (9 shas, 2 item ids, 2 finding ids, 2 paths, 2 slice ids, 2 `QA`
  // role names), 0 in the plain answer; 166 + 259 = 425 words by a whitespace split outside node (`grep -P '(*UTF)[\p{L}\p{N}]'`; `→` is no
  // word); 1900 / 425 = 4.47.
  assert.deepEqual({ items: gate2.items, answerFirst: gate2.answerFirst, jargonPer100: gate2.jargonPer100 }, { items: 2, answerFirst: 1, jargonPer100: 4.47 });
  // The question and the pilot's reply only: 13 words, 3 tokens (S6, deck/foo.mjs, 1a2b3c4d); sentences 7, 3, 3.
  assert.deepEqual(rows.find((row) => row.kind === 'question'), { kind: 'question', items: 1, wordsPerSentence: 3, jargonPer100: 23.08 });
});

test("a gate2's answer is counted alone, role names exempt, the checks below it left out", () => {
  const body = [
    'Straight answer: better, see 1a2b3c4d.',
    'Better: QA ran it.',
    'Worse or costlier: none.',
    'How sure: sure.',
    'My read: Sign off.',
    '',
    '| check | evidence |',
    '| --- | --- |',
    '| 0123abcd | deck/x.mjs |',
  ].join('\n');
  const [row] = wordingCounts([{ kind: 'gate2', body, replies: [] }, { kind: 'gate2', body: fixture('gate2-old-body.md'), replies: [] }], ['qa']);
  // Hand count over the answer only: 5 + 4 + 4 + 3 + 4 = 20 words, 1 token (the sha; `QA` is exempt, A7); the old body has no answer.
  assert.equal(row.answerJargonPer100, 5);
  // No answer at all is no count, not a clean 0.
  assert.equal(wordingCounts([{ kind: 'gate2', body: fixture('gate2-old-body.md'), replies: [] }], [])[0].answerJargonPer100, null);
});

test('a store with no pilot words counts zero, not NaN', () => {
  const rows = wordingCounts([{ kind: 'question', author: 'user', body: 'S6 in deck/a.mjs?', replies: [{ from: 'user', text: 'S7.' }] }], []);
  assert.deepEqual(rows, [{ kind: 'question', items: 1, wordsPerSentence: 0, jargonPer100: 0 }]);
});

test('a kind the deck does not name is counted as other, so no store string reaches the output', () => {
  const rows = wordingCounts([{ kind: '\u001b[31msecret words', body: 'Hi there.', replies: [] }, { kind: 'chat', body: 'Done.', replies: [] }], []);
  assert.deepEqual(rows, [
    { kind: 'chat', items: 1, wordsPerSentence: 1, jargonPer100: 0 },
    { kind: 'other', items: 1, wordsPerSentence: 2, jargonPer100: 0 },
  ]);
});

test('a body over the plain check bound is still counted, line by line', () => {
  const body = Array.from({ length: 400 }, () => 'See S6 now.').join('\n');
  const [row] = wordingCounts([{ kind: 'report', body, replies: [] }], []);
  assert.deepEqual(row, { kind: 'report', items: 1, wordsPerSentence: 3, jargonPer100: 33.33 });
});

test('the script reads a store and prints counts, never the text', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'measure-wording-'));
  try {
    const store = path.join(dir, 'deck.json');
    fs.writeFileSync(store, JSON.stringify({ items: items() }));
    const before = storeText(dir);
    const json = cli('--store', store, '--json');
    assert.equal(json.status, 0, json.stderr);
    assert.equal(JSON.parse(json.stdout).find((row) => row.kind === 'gate2').answerFirst, 1);
    const table = cli('--store', store);
    assert.equal(table.status, 0, table.stderr);
    assert.doesNotMatch(table.stdout, /Straight answer|itm_|deck\/foo/);
    assert.equal(storeText(dir), before);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a bad argument or an unreadable store exits 2', () => {
  assert.equal(cli().status, 2);
  assert.equal(cli('--store').status, 2);
  assert.equal(cli('--store', 'x.json', '--bogus').status, 2);
  assert.equal(cli('--store', path.join(os.tmpdir(), 'no-such-measure-wording', 'deck.json')).status, 2);
});
