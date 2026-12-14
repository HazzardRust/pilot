/**
 * `pilot integrate <slice>` with no `--trailer` takes the slice's recorded lines from run.json,
 * `trailers[S<n>].lines` of the row whose `branch` is the slice (evidence-trailers spec 2, 3; A2, A3):
 * held to the deck's trailer rule, bound to the tip `at` they were reported for, and overruled whole
 * by any `--trailer` given.
 *
 * The run.json the deck mirrors is written into the clone uncommitted, as the deck writes it, so the
 * record can name the slice tip the fixture made. Nothing reaches a real remote.
 */

import { gitFixture } from './lib/git-fixture.mjs';
import { seed } from './lib/seed.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const { integrate } = await import('../integrate.mjs');
const { githubHost } = await import('../../deck/host-github.mjs');
const { nextRecord, recordFields } = await import('../../deck/runs.mjs');

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

const ROWS = [{ slice: 'S1 One thing', state: 'pushed', branch: 'slice/demo-s1' }];

const SLICE_FILE = [
  '# S1 One thing',
  '',
  'Reviewers: `pilot:typescript-reviewer`, `pilot:security-reviewer`',
  '',
  '## Behaviours',
  '',
  '1. `a known word returns its entry` (test): `lookup` → the entry',
  '2. `the page lists the words` (look): the list renders in a browser',
  '',
].join('\n');

/** The lines an implementer reported, as the pilot sends them in its `pushed` call. */
const LINES = [
  'Reviewed-by: pilot:typescript-reviewer: approve',
  'Reviewed-by: pilot:security-reviewer: approve',
  'Evidence: B1 test: lookup red before, green after',
  'Evidence: B2 look: the list showed three words',
];

/** A bare origin, a clone on `feat/demo` holding the slice file, and a pushed `slice/demo-s1`. */
function scratchRepos(t) {
  return gitFixture(t, 'integrate-record-trailers', (root) => {
    const { origin, sha } = seed(root, [
      { branch: 'main', files: { 'docs/design/demo/run.json': `${JSON.stringify({ slug: 'demo', slices: ROWS }, null, 2)}\n` }, message: 'base' },
      { branch: 'feat/demo', from: 'main', files: { 'docs/design/demo/slices/S1.md': SLICE_FILE }, message: 'slice file' },
      { branch: 'slice/demo-s1', from: 'main', files: { 's1.txt': 'x\n' }, message: 'implementer commit' },
    ], { pilot: 'main' });
    const work = path.join(root, 'work');
    git(root, 'clone', '-q', '-b', 'feat/demo', origin, work);
    return { origin, work, before: sha['feat/demo'], main: sha.main, tip: sha['slice/demo-s1'] };
  });
}

/** A hand-edited run.json, `trailers` as given, written where integrate reads it: what the deck would refuse. */
function record(work, trailers) {
  const file = path.join(work, 'docs', 'design', 'demo', 'run.json');
  fs.writeFileSync(file, `${JSON.stringify({ slug: 'demo', slices: ROWS, trailers }, null, 2)}\n`);
}

/** The record as the deck writes it: `trailers` through its own `recordFields` and `nextRecord` (S1). */
const deckRecord = (work, trailers) => record(work, nextRecord({ slug: 'demo', slices: ROWS }, recordFields({ slug: 'demo', trailers })).trailers);

const passing = `node -e "console.log('ℹ pass 1'); console.log('ℹ fail 0')"`;
const host = githubHost((args) => (args[0] === 'pr' ? '[]' : 'me\n'));
const run = (work, trailers) => integrate('slice/demo-s1', { cwd: work, test: passing, install: () => {}, host, push: false, ...(trailers ? { trailers } : {}) });

/** The slice merge's trailers, one per line, as `git log --format=%(trailers)` prints them. */
const mergeTrailers = (work) => git(work, 'log', '-1', '--merges', '--format=%(trailers)').split('\n').filter(Boolean);

test('integrate reads the record: with no --trailer, the merge carries the recorded lines 1 for 1', (t) => {
  const { work, tip } = scratchRepos(t);
  deckRecord(work, { S1: { at: tip.slice(0, 7), lines: LINES } });

  const result = run(work);

  assert.equal(result.ok, true, result.line);
  assert.deepEqual(mergeTrailers(work), LINES);
});

test('argv wins whole: a --trailer given leaves every recorded line out', (t) => {
  const { work, tip } = scratchRepos(t);
  deckRecord(work, { S1: { at: tip, lines: LINES } });
  const argv = [
    'Reviewed-by: pilot:typescript-reviewer: approve, from argv',
    'Reviewed-by: pilot:security-reviewer: approve, from argv',
    'Evidence: B1 test: argv red then green',
    'Evidence: B2 look: argv saw the list',
  ];

  const result = run(work, argv);

  assert.equal(result.ok, true, result.line);
  assert.deepEqual(mergeTrailers(work), argv);
});

test('a hand-edited record is held to the rule: a Co-Authored-By line is refused, nothing merged', (t) => {
  const { origin, work, before, tip } = scratchRepos(t);
  record(work, { S1: { at: tip, lines: [...LINES, 'Co-Authored-By: x'] } });

  const result = run(work);

  assert.equal(result.ok, false);
  assert.equal(result.line, 'NOT integrated slice/demo-s1: trailers.S1.lines[4] has the key Co-Authored-By, not one of Evidence, Reviewed-by, Fixes, Review; nothing merged or pushed');
  assert.equal(git(work, 'rev-parse', 'HEAD'), before, 'HEAD unmoved');
  assert.equal(git(origin, 'rev-parse', 'feat/demo'), before, 'nothing pushed');
});

test('a moved tip is refused: lines recorded at an earlier tip name both SHAs, feat tip unchanged', (t) => {
  const { origin, work, before, main, tip } = scratchRepos(t);
  deckRecord(work, { S1: { at: main, lines: LINES } });

  const result = run(work);

  assert.equal(result.ok, false);
  assert.equal(result.line, `NOT integrated slice/demo-s1: slice/demo-s1 tip ${tip.slice(0, 7)} is not the recorded at ${main.slice(0, 7)}; re-send trailers.S1; nothing merged or pushed`);
  assert.equal(git(work, 'rev-parse', 'HEAD'), before, 'HEAD unmoved');
  assert.equal(git(origin, 'rev-parse', 'feat/demo'), before, 'nothing pushed');
});

test('a hand-edited at or lines off the deck\'s shape is refused naming the field, nothing merged', (t) => {
  const { origin, work, before, tip } = scratchRepos(t);
  const cases = [
    [{ at: 'zzz', lines: LINES }, 'trailers.S1.at is not a commit SHA, 7 to 40 hex characters'],
    [{ at: tip, lines: 'Evidence: B1 test: one string' }, 'trailers.S1.lines is not a list of at most 24 trailer lines'],
    [{ at: tip, lines: Array.from({ length: 25 }, (_, i) => `Evidence: B${i + 1} test: seen`) }, 'trailers.S1.lines is not a list of at most 24 trailer lines'],
  ];
  for (const [entry, why] of cases) {
    record(work, { S1: entry });

    const result = run(work);

    assert.equal(result.line, `NOT integrated slice/demo-s1: ${why}; nothing merged or pushed`);
    assert.equal(git(work, 'rev-parse', 'HEAD'), before, 'HEAD unmoved');
    assert.equal(git(origin, 'rev-parse', 'feat/demo'), before, 'nothing pushed');
  }
});
