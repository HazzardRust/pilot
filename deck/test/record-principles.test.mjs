/**
 * S4 of fundamentalist-evidence: the record says who found what, whether it was
 * fixed, and whether the principles pass ran (spec 4, 5, 6; L5, A3, A6, A7).
 *
 * Every test takes its own store; nothing here touches the home deck.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { tempDeck } from '../testUtils.mjs';

const { recordFor, registerRun } = await import('../store.mjs');
const { FINISHED_CLEAN, nextRecord, recordFields } = await import('../runs.mjs');
const { MAX_REPORT_CHARS } = await import('../items-bounds.mjs');
const { callTool } = await import('../server.mjs');

const MINE = path.join('D:', 'work', 'pilot');
const SHA = '48882f8f';
const kept = (more = {}) => ({ source: 'fundamentalist', decision: 'kept', what: 'F1 drop the helper', ...more });
const ran = { ran: true, at: SHA, report: '| check | result |\n| diff coverage | 91% |' };
const refusal = (pattern) => (err) => err.name === 'RunRefusal' && pattern.test(err.message);

test('a finding without a source is refused, and so is a string line', () => {
  assert.throws(() => recordFields({ slug: 'x', findings: [{ decision: 'kept', what: 'x' }] }), refusal(/source/));
  assert.throws(() => recordFields({ slug: 'x', findings: ['kept: F1 drop the helper'] }), refusal(/finding/));
  assert.throws(() => recordFields({ slug: 'x', findings: [kept({ source: 'pilot' })] }), refusal(/source/));
  for (const source of ['fundamentalist', 'qa', 'security', 'reviewer', 'user']) {
    assert.equal(recordFields({ slug: 'x', findings: [kept({ source })] }).findings[0].source, source);
  }
});

test('a kept finding resolves one way', () => {
  assert.throws(() => recordFields({ slug: 'x', findings: [kept({ fixed: SHA, notFixed: 'later' })] }), refusal(/fixed/));
  assert.throws(() => recordFields({ slug: 'x', findings: [kept({ fixed: 'zz' })] }), refusal(/fixed/));
  assert.throws(() => recordFields({ slug: 'x', findings: [kept({ decision: 'dropped', fixed: SHA })] }), refusal(/dropped/));
  assert.throws(() => recordFields({ slug: 'x', findings: [kept({ decision: 'maybe' })] }), refusal(/decision/));
  assert.deepEqual(recordFields({ slug: 'x', findings: [kept({ fixed: SHA })] }).findings, [kept({ fixed: SHA })]);
});

test('a clean finish needs every kept line resolved; an abandoned one does not', () => {
  const open = { slug: 'x', principles: ran, findings: [kept(), { source: 'qa', decision: 'dropped', what: 'F2 rename' }] };
  assert.throws(() => nextRecord(open, { finished: FINISHED_CLEAN }), refusal(/F1 drop the helper/));
  const resolved = nextRecord(open, recordFields({ slug: 'x', findings: [kept({ notFixed: 'out of scope' })], finished: FINISHED_CLEAN }));
  assert.equal(resolved.finished, FINISHED_CLEAN);
  assert.equal(nextRecord(open, { finished: 'abandoned by the user' }).finished, 'abandoned by the user');
  assert.equal(nextRecord({ slug: 'x' }, { finished: 'abandoned by the user' }).finished, 'abandoned by the user');
});

test('through deck_status the clean-finish refusal is a refused call naming the line, and nothing is written', (t) => {
  tempDeck(t);
  const run = registerRun({ repo: MINE, pid: process.pid });
  callTool('deck_status', { run: run.id, slug: 'x', slices: [], principles: ran, findings: [kept()] });

  assert.throws(() => callTool('deck_status', { run: run.id, slug: 'x', slices: [], finished: FINISHED_CLEAN }), {
    name: 'DeckRefusal',
    message: /F1 drop the helper/,
  });
  assert.equal(recordFor(MINE).finished, undefined, 'the record is not finished');
});

test('ran-none differs from not-run', () => {
  assert.throws(() => nextRecord({ slug: 'x', findings: [] }, { finished: FINISHED_CLEAN }), refusal(/principles/));
  const none = nextRecord({ slug: 'x' }, recordFields({ slug: 'x', principles: ran, findings: [], finished: FINISHED_CLEAN }));
  assert.deepEqual([none.finished, none.findings, none.principles.ran], [FINISHED_CLEAN, [], true]);
  const notRun = recordFields({ slug: 'x', principles: { ran: false, why: 'the user abandoned step 7' } }).principles;
  assert.deepEqual(notRun, { ran: false, why: 'the user abandoned step 7' });
  assert.throws(() => recordFields({ slug: 'x', principles: { ran: true, at: SHA } }), refusal(/report/));
  assert.throws(() => recordFields({ slug: 'x', principles: { ran: false } }), refusal(/why/));
  assert.throws(() => recordFields({ slug: 'x', principles: { ran: 'yes', at: SHA, report: 'r' } }), refusal(/principles/));
  assert.throws(() => recordFields({ slug: 'x', principles: { ...ran, report: 'r'.repeat(MAX_REPORT_CHARS + 1) } }), refusal(/report/));
  assert.equal(recordFields({ slug: 'x', principles: { ...ran, report: 'r'.repeat(MAX_REPORT_CHARS) } }).principles.report.length, MAX_REPORT_CHARS);
});

test('old string findings still read', () => {
  const stored = { slug: 'x', findings: ['kept: F1 drop the helper', 'dropped: F2 rename'], next: 'S2' };
  assert.deepEqual(nextRecord(stored, recordFields({ slug: 'x', next: 'S3' })).findings, stored.findings);
});

test('the report rides the record but never run.json', (t) => {
  tempDeck(t);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-wt-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const repo = path.join(root, 'repo');
  const worktree = path.join(root, 'repo-feat');
  fs.mkdirSync(path.join(repo, '.git', 'worktrees', 'repo-feat'), { recursive: true });
  fs.mkdirSync(worktree);
  fs.writeFileSync(path.join(worktree, '.git'), `gitdir: ${path.join(repo, '.git', 'worktrees', 'repo-feat')}\n`);
  const run = registerRun({ repo, pid: process.pid });

  callTool('deck_status', { run: run.id, slug: 'x', artefact: 'docs/design/x/architecture.md', slices: [], worktree, principles: ran });

  const mirrored = JSON.parse(fs.readFileSync(path.join(worktree, 'docs', 'design', 'x', 'run.json'), 'utf8'));
  assert.deepEqual(mirrored.principles, { ran: true, at: SHA });
  assert.equal(recordFor(repo).principles.report, ran.report, 'the deck keeps the report');
  const order = Object.keys(recordFor(repo)).filter((key) => key !== 'tests');
  assert.equal(order.at(-1), 'principles', 'stored last, past the session-start clip');
});
