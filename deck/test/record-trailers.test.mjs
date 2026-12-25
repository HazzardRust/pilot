/** S1 of evidence-trailers: the run record keeps a slice's trailer lines (spec 1, 4; L2-L5). Each test has its own store. */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { tempDeck } from '../testUtils.mjs';

const { recordFor, registerRun } = await import('../store.mjs');
const { nextRecord, recordFields } = await import('../runs.mjs');
const { callTool, createDeckHttpServer } = await import('../server.mjs');
const { MAX_SLICE_TRAILERS, MAX_TRAILER_CHARS, trailerRefusal } = await import('../../scripts/trailers.mjs');

const SHA = '48882f8f';
const LINES = [
  'Evidence: B1 test: "quoted" café — naïve \\ backslash, the lines survived a restart',
  'Reviewed-by: pilot:typescript-reviewer Verdict: APPROVE',
  'Fixes: deck: deck/test/record-trailers.test.mjs',
];
const refusal = (pattern) => (err) => err.name === 'RunRefusal' && pattern.test(err.message);

/** A scratch repository and a worktree of it, the way git lays one out. */
const aWorktree = (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-wt-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const repo = path.join(root, 'repo');
  const worktree = path.join(root, 'repo-feat');
  fs.mkdirSync(path.join(repo, '.git', 'worktrees', 'repo-feat'), { recursive: true });
  fs.mkdirSync(worktree);
  fs.writeFileSync(path.join(worktree, '.git'), `gitdir: ${path.join(repo, '.git', 'worktrees', 'repo-feat')}\n`);
  return { repo, worktree };
};

async function daemon(t) {
  const server = createDeckHttpServer({ secret: null });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const close = () => new Promise((resolve) => server.closeAllConnections() ?? server.close(resolve));
  t.after(() => (server.listening ? close() : undefined));
  return { base: `http://127.0.0.1:${server.address().port}`, close };
}

test('lines survive a deck restart, byte-identical on the record and in run.json', async (t) => {
  tempDeck(t);
  const { repo, worktree } = aWorktree(t);
  const first = await daemon(t);
  const run = registerRun({ repo, pid: process.pid });

  callTool('deck_status', { run: run.id, slug: 'x', artefact: 'docs/design/x/architecture.md', slices: [{ slice: 'S1', state: `pushed ${SHA.slice(0, 7)}` }], worktree, trailers: { S1: { at: SHA, lines: LINES } } });
  await first.close();
  const second = await daemon(t);

  const served = await (await fetch(`${second.base}/api/record?repo=${encodeURIComponent(repo)}`)).json();
  assert.deepEqual(served.record.trailers, { S1: { at: SHA, lines: LINES } });
  const mirrored = JSON.parse(fs.readFileSync(path.join(worktree, 'docs', 'design', 'x', 'run.json'), 'utf8'));
  assert.deepEqual(mirrored.trailers, { S1: { at: SHA, lines: LINES } });
  assert.equal(mirrored.slices[0].trailers, undefined, 'never a cell on a slice row (L2)');
});

test("one slice's write leaves another's; a re-send replaces it whole; lines [] drops it", () => {
  const s1 = { at: SHA, lines: [LINES[0], LINES[1]] };
  const s2 = { at: 'abcdef1', lines: [LINES[2]] };
  const first = nextRecord({ slug: 'x' }, recordFields({ slug: 'x', trailers: { S1: s1 } }));
  const both = nextRecord(first, recordFields({ slug: 'x', trailers: { S2: s2 } }));
  assert.deepEqual(both.trailers, { S1: s1, S2: s2 });

  const again = { at: 'abcdef2', lines: [LINES[1]] };
  const replaced = nextRecord(both, recordFields({ slug: 'x', trailers: { S1: again } }));
  assert.deepEqual(replaced.trailers, { S1: again, S2: s2 });

  const dropped = nextRecord(replaced, recordFields({ slug: 'x', trailers: { S1: { at: SHA, lines: [] } } }));
  assert.deepEqual(dropped.trailers, { S2: s2 });
  const none = nextRecord(dropped, recordFields({ slug: 'x', trailers: { S2: { at: SHA, lines: [] } } }));
  assert.equal(Object.hasOwn(none, 'trailers'), false, 'no empty field left behind');

  const untouched = nextRecord(both, recordFields({ slug: 'x', next: 'S3' }));
  assert.deepEqual(untouched.trailers, both.trailers, 'a call without trailers keeps them');
});

test('bad lines are refused by name', () => {
  assert.equal(trailerRefusal(LINES[0]), null);
  assert.match(trailerRefusal('Evidence: one\nEvidence: two'), /line/);
  assert.match(trailerRefusal('Co-Authored-By: Someone <a@b.c>'), /Co-Authored-By/);
  assert.match(trailerRefusal('Evidence: colour \x1b[31mred'), /control/);
  assert.match(trailerRefusal('Evidence: hidden ‮ turn'), /control/);
  assert.match(trailerRefusal(`Evidence: ${'e'.repeat(MAX_TRAILER_CHARS - 'Evidence: '.length + 1)}`), new RegExp(String(MAX_TRAILER_CHARS)));
  assert.equal(trailerRefusal(`Evidence: ${'e'.repeat(MAX_TRAILER_CHARS - 'Evidence: '.length)}`), null, '400 is kept');
  assert.notEqual(trailerRefusal(7), null);
  assert.notEqual(trailerRefusal('Evidence:no space'), null);

  const many = Array.from({ length: MAX_SLICE_TRAILERS + 1 }, (_, i) => `Evidence: B${i} run: seen`);
  assert.throws(() => recordFields({ slug: 'x', trailers: { S1: { at: SHA, lines: many } } }), refusal(/^trailers\.S1\.lines /));
  assert.equal(recordFields({ slug: 'x', trailers: { S1: { at: SHA, lines: many.slice(1) } } }).trailers.S1.lines.length, MAX_SLICE_TRAILERS);
  assert.throws(() => recordFields({ slug: 'x', trailers: { X1: { at: SHA, lines: [] } } }), refusal(/^trailers\.X1 /));
  assert.throws(() => recordFields({ slug: 'x', trailers: { S1: { at: 'zz', lines: [] } } }), refusal(/^trailers\.S1\.at /));
  assert.throws(() => recordFields({ slug: 'x', trailers: { S1: { at: SHA, lines: ['Signed-off-by: x'] } } }), refusal(/^trailers\.S1\.lines\[0\] /));
  assert.throws(() => recordFields({ slug: 'x', trailers: { S1: { at: SHA } } }), refusal(/^trailers\.S1\.lines /));
  assert.throws(() => recordFields({ slug: 'x', trailers: [] }), refusal(/^trailers /));
  assert.throws(() => recordFields({ trailers: { S1: { at: SHA, lines: [] } } }), refusal(/^trailers belongs/));
});

test('through deck_status a bad line is a refused call, and nothing is written', (t) => {
  tempDeck(t);
  const run = registerRun({ repo: path.join('D:', 'work', 'pilot'), pid: process.pid });
  assert.throws(() => callTool('deck_status', { run: run.id, slug: 'x', slices: [], trailers: { S1: { at: SHA, lines: ['Co-Authored-By: x'] } } }), {
    name: 'DeckRefusal',
    message: /trailers\.S1\.lines\[0\]/,
  });
  assert.equal(recordFor(run.repo), null, 'no record written');
});

test('old records still read, and a seeded record with trailers carries them', () => {
  // deck/scratch.mjs reads a seeded run.json through recordFields, whole.
  const seed = { slug: 'x', feature: 'x', slices: [{ slice: 'S1', state: 'integrated' }], next: 'S2' };
  assert.equal(Object.hasOwn(recordFields(seed), 'trailers'), false);
  assert.deepEqual(recordFields({ ...seed, trailers: { S1: { at: SHA, lines: LINES } } }).trailers, { S1: { at: SHA, lines: LINES } });
});
