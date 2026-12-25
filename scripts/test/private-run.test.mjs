// S4 of private-run-files (spec 1, 9, 10; F2, F4, L2, L10): a run integrates and lands with no plan in the repository.
import { tempDeck } from '../../deck/testUtils.mjs';
import { gitFixture } from './lib/git-fixture.mjs';
import { seed } from './lib/seed.mjs';

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const { registerRun } = await import('../../deck/store.mjs');
const { callTool } = await import('../../deck/server.mjs');
const { integrate, publicTrailers } = await import('../integrate.mjs');
const { recordIn } =await import('../worktrees.mjs');

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }).trim();
const read = (...file) => fs.readFileSync(path.join(...file), 'utf8');
const put = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

const ARTEFACT = 'plans/demo/architecture.md';

/**
 * A bare origin and a clone on `feat/demo`, which is where its base is; `slice/demo-s1` holds one commit.
 * `folder` is the run's folder in a deck store of this test's own.
 */
function repositories(t) {
  const deck = tempDeck(t);
  const made = gitFixture(t, 'private-run', (root) => {
    const { origin, sha } = seed(root, [
      { branch: 'main', files: { 'shared.txt': 'one\n' }, message: 'base' },
      { branch: 'slice/demo-s1', files: { 's1.txt': 'x\n' }, message: 'implementer commit' },
    ], { pilot: 'main', 'feat/demo': 'main' });
    const work = path.join(root, 'work');
    git(root, 'clone', '-q', '-b', 'feat/demo', origin, work);
    // The run store's key, as the first `pilot plan dir` writes it.
    fs.appendFileSync(path.join(work, '.git', 'config'), '[pilot]\n\tplans = demo-0123456789ab\n');
    return { origin, work, tip: sha['slice/demo-s1'] };
  });
  return { ...made, folder: path.join(deck, 'plans', 'demo-0123456789ab', 'demo') };
}

/** Slice S1's evidence, as the co-pilot records it. */
const LINES = ['Evidence: B1 test: red then green', 'Reviewed-by: pilot:typescript-reviewer none', 'Review: pilot:typescript-reviewer a1 0/0/0/0/0 0 0 0 0'];

/** The run's record as the deck writes it: S1 is `slice/demo-s1` at `tip`, with its evidence. */
async function recorded({ work, tip }, more) {
  const run = registerRun({ repo: work, pid: process.pid });
  await callTool('deck_status', {
    run: run.id, slug: 'demo', artefact: ARTEFACT, worktree: work, base: 'pilot',
    slices: [{ slice: 'S1 A thing', branch: 'slice/demo-s1', state: 'pushed' }], trailers: { S1: { at: tip, lines: LINES } }, ...more,
  });
}

test('the record goes to the run folder', async (t) => {
  const { work, folder } = repositories(t);
  const run = registerRun({ repo: work, pid: process.pid });
  const status = (more) => callTool('deck_status', { run: run.id, slug: 'demo', artefact: ARTEFACT, worktree: work, slices: [], ...more });

  // Sent together: the second is the record that stands, whichever write ends first.
  const answers = await Promise.all([
    status({ next: 'one', principles: { ran: true, at: '48882f8f', report: 'a report' } }),
    status({ next: 'two' }),
  ]);

  assert.match(answers[1].content[0].text, /run\.json and principles\.md written/);
  const record = JSON.parse(read(folder, 'run.json'));
  assert.equal(record.next, 'two');
  assert.deepEqual(record.principles, { ran: true, at: '48882f8f' }, 'the report is beside the record, not in it');
  assert.match(read(folder, 'principles.md'), /^# Principles review of demo at 48882f8f\n\na report\n$/);
  assert.equal(git(work, 'status', '--porcelain', '--untracked-files=all'), '');
  assert.deepEqual(fs.readdirSync(path.dirname(path.dirname(folder))), ['demo-0123456789ab'], 'no half-written file is left');

  await status({ principles: { ran: false, why: 'the user stopped it' } });
  assert.deepEqual(fs.readdirSync(folder), ['run.json'], 'a pass that did not run leaves no report');
});

test('integrate reads it back', async (t) => {
  const made = repositories(t);
  const { work, folder, tip } = made;
  assert.equal(recordIn(work, 'feat/demo'), null, 'no record yet');

  await recorded(made);
  const found = recordIn(work, 'feat/demo');
  assert.deepEqual({ ...found, record: undefined }, { slug: 'demo', kind: 'store', dir: folder, record: undefined });
  assert.equal(found.record.base, 'pilot');
  assert.deepEqual(found.record.trailers, { S1: { at: tip, lines: LINES } });
  assert.equal(recordIn(work, 'feat/other'), null, 'another run of the repository');
  assert.equal(recordIn(work, 'fix/demo'), null, 'not a feature branch');

  const dir = path.join(work, 'docs', 'design', 'old');
  put(path.join(dir, 'run.json'), '{"slug":"old","base":"main","trailers":{}}\n');
  assert.deepEqual(recordIn(work, 'feat/old'), { slug: 'old', kind: 'repo', dir, record: { slug: 'old', base: 'main', trailers: {} } });
});

/** `integrate` of S1 with a green test command, no host and no live process to ask for. */
const integrateS1 = (work, more) => integrate('slice/demo-s1', { cwd: work, test: 'node -e 0', host: null, holder: () => null, install: () => {}, ...more });

test('a slice commit holds no evidence line', async (t) => {
  const lines = [...LINES, 'Fixes: gate: suite', 'Co-Authored-By: someone <a@example.com>'];
  assert.deepEqual(publicTrailers('store', lines), [LINES[1], 'Fixes: gate: suite']);
  assert.deepEqual(publicTrailers('repo', lines), lines);
  assert.deepEqual(publicTrailers(undefined, lines), lines, 'no record at all');

  const made = repositories(t);
  const { origin, work, folder } = made;
  // The base has moved, so integrate makes both of its commits: the base merge and the slice.
  git(work, 'checkout', '-q', '-b', 'moved', 'origin/pilot');
  git(work, 'commit', '-q', '--allow-empty', '-m', 'another run');
  git(work, 'push', '-q', 'origin', 'moved:pilot');
  git(work, 'checkout', '-q', 'feat/demo');
  await recorded(made);

  put(path.join(folder, 'slices', 'S1.md'), '# S1 A thing\n\n## Behaviours\n\n1. `one` (test): `f` → 1.\n2. `two` (test): `f` → 2.\n');
  const refused = integrateS1(work);
  assert.equal(refused.ok, false);
  assert.match(refused.line, /S1: B2 has no --trailer/);

  put(path.join(folder, 'slices', 'S1.md'), '# S1 A thing\n\n## Behaviours\n\n1. `one` (test): `f` → 1.\n');
  const done = integrateS1(work);
  assert.equal(done.ok, true, done.line);
  const messages = git(origin, 'log', '--first-parent', '--format=%B', 'main..feat/demo').split('\n').filter(Boolean);
  assert.deepEqual(messages, ['feat(demo): S1 a thing', LINES[1], 'Merge base pilot', LINES[1]]);
});

test('a record is looked for without making a run store', (t) => {
  const { work } = repositories(t);
  git(work, 'config', '--local', '--unset', 'pilot.plans');
  fs.mkdirSync(path.join(process.env.PILOT_DECK_DIR, 'plans'), { recursive: true });
  assert.equal(recordIn(work, 'feat/demo'), null);
  assert.throws(() => git(work, 'config', '--local', 'pilot.plans'), 'no key was written');
});
