// S8 of private-run-files (spec 6; E11-E13, L11, A4): finished runs' folders leave the repository, every file kept.
import { FAKE_HOME } from './lib/fake-home.mjs';
import { gitFixture } from './lib/git-fixture.mjs';

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { main, planHome, savePlan } from '../plan-home.mjs';
import { finishedRuns, movePlans } from '../plan-move.mjs';
import { fakeGh } from './lib/land-repos.mjs';

delete process.env.PILOT_DECK_DIR; // the store is the fake home's
const PILOT = 'me-pilot';
process.env.PILOT_BRANCH = PILOT; // the gate names another
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const STORE = path.join(FAKE_HOME, '.claude', 'pilot');

const raw = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
const git = (cwd, ...args) => raw(cwd, ...args).toString().trim();
const put = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

const NOTES = Buffer.from([0xff, 0x00, 0x0d, 0x0a, 0x24, 0x49, 0x64, 0x24, 0x0a, 0x80]);
const FILES = {
  'code.js': 'code\n',
  'docs/readme.md': 'see docs/design/done-longer/ and nothing else\n',
  'docs/adr/0001-one.md': 'paths: docs/design/done/architecture.md, docs/design/done/notes.bin\n',
  'docs/adr/0002-two.md': 'paths: docs/design/live/architecture.md\n',
  'docs/design/done/architecture.md': 'the plan\r\n',
  'docs/design/done/notes.bin': NOTES,
  'docs/design/done/slices/S1.md': 'names docs/design/done/ itself\n',
  'docs/design/done/run.json': '{"slug":"done","feature":"it"}', // the mirror lags the store's record, which has ended
  'docs/design/live/architecture.md': 'a live plan\n',
};

/** A clone whose origin has `files` on its default and pilot branches, checked out; an empty run store. */
function clone(t, key, files) {
  fs.rmSync(path.join(STORE, 'plans'), { recursive: true, force: true });
  return gitFixture(t, key, (root) => {
    const repo = path.join(root, 'app');
    git(root, 'init', '-q', '--bare', '-b', 'main', 'origin.git');
    git(root, 'init', '-q', '-b', 'main', repo);
    for (const [name, text] of Object.entries(files)) put(path.join(repo, name), text);
    git(repo, 'add', '.');
    git(repo, 'commit', '-q', '-m', 'files');
    git(repo, 'remote', 'add', 'origin', '../origin.git');
    git(repo, 'push', '-q', 'origin', 'main', `main:${PILOT}`);
    return repo;
  });
}
const repository = (t) => clone(t, 'repo', FILES);

const record = (slug, more = {}) => ({ repo: 'c:/any/clone', record: { slug, ...more } });
const ended = { finished: 'closing report posted', feature: 'it' };
const DECK = { items: [], records: [record('done', ended), record('live')] };
const deck = () => DECK;
/** What the PR's branch, or the pilot branch with none, holds under `dir`: path to blob. */
const tree = (repo, rev, dir = '.') => git(repo, 'ls-tree', '-r', rev, '--', dir).split('\n').filter(Boolean);
const moves = (repo) => git(repo, 'for-each-ref', '--format=%(refname:short)', 'refs/heads/chore', 'refs/remotes/origin/chore');

test('finished folders go, live ones stay', (t) => {
  const names = ['done', 'no-record', 'planned', 'given-up', 'ticketed', 'linked', 'unfinished', 'branched', 'branch', 'mirrored', 'namesake', 'waited-on', 'torn', 'Odd_Name'];
  const repo = clone(t, 'live', {
    ...Object.fromEntries(names.map((name) => [`docs/design/${name}/architecture.md`, name])),
    'docs/design/done/run.json': '{"slug":"done","feature":"it"}',
    'docs/design/mirrored/run.json': '{"slug":"mirrored"}',
    'docs/design/namesake/run.json': '{"slug":"namesake","feature":"this one"}',
    'docs/design/torn/run.json': '{',
    'docs/design/loose.md': 'in no folder',
  });
  const ahead = git(repo, 'commit-tree', 'HEAD^{tree}', '-p', 'HEAD', '-m', 'ahead');
  git(repo, 'update-ref', 'refs/remotes/origin/slice/branched-s2', ahead);
  git(repo, 'update-ref', 'refs/heads/feat/no-record', 'HEAD'); // merged
  const ticket = (id, more) => ({ id, kind: 'ticket', title: `about ${id}`, repo: 'c:/any/worktree', ...more });
  const { finished, live } = finishedRuns({
    repo,
    deck: () => ({
      items: [
        ticket('itm_1', { plan: { slug: 'ticketed' } }),
        ticket('itm_2', {}),
        ticket('itm_5', { body: 'built from `docs\\design\\waited-on\\architecture.md`, the second half' }),
        ticket('itm_3', { plan: { slug: 'done' }, resolvedAt: '2026-12-01T00:00:00.000Z' }),
        { id: 'itm_4', kind: 'question', title: 'no ticket', plan: { slug: 'done' } },
      ],
      records: [
        record('done', ended), record('given-up', { finished: 'abandoned by the user' }), record('planned', { finished: 'planned' }), record('linked', { ...ended, ticket: 'itm_2' }),
        record('unfinished', ended), record('unfinished', { ticket: 'itm_3' }), record('branched', ended), record('branch', ended), record('namesake', ended),
      ],
    }),
  });
  assert.deepEqual(finished.sort(), ['branch', 'done', 'given-up', 'no-record']);
  const why = Object.fromEntries(live.map((run) => [run.slug, run.why]));
  assert.deepEqual(Object.keys(why).sort(), ['Odd_Name', 'branched', 'linked', 'mirrored', 'namesake', 'planned', 'ticketed', 'torn', 'unfinished', 'waited-on']);
  assert.match(why.ticketed, /open ticket itm_1: about itm_1/);
  assert.match(why['waited-on'], /open ticket itm_5/);
  assert.match(why.linked, /open ticket itm_2/);
  assert.match(why.unfinished, /unfinished run record/);
  assert.match(why.planned, /unfinished run record/);
  assert.match(why.branched, /unmerged branch origin\/slice\/branched-s2/);
  assert.match(why.mirrored, /docs\/design\/mirrored\/run\.json/);
  assert.match(why.Odd_Name, /name/);
});

test('every file is kept', (t) => {
  const repo = repository(t);
  put(path.join(repo, 'docs/design/done/architecture.md'), 'edited here, never committed');
  const theirs = planHome({ repo, slug: 'done', artefact: 'plans/done/architecture.md' });
  put(theirs.file('architecture.md'), 'there before');
  const before = [git(repo, 'status', '--porcelain'), git(repo, 'rev-parse', 'HEAD')];
  const fake = fakeGh([]);
  const { moved, left, pr } = movePlans({ repo, deck, host: fake.host });
  assert.deepEqual([moved, left.map((run) => run.slug), pr], [['done'], ['live'], { number: 900 }]);

  const root = path.dirname(theirs.dir);
  const kept = Object.entries(FILES).filter(([name]) => name.startsWith('docs/design/done/'));
  assert.equal(tree(root, 'HEAD').length, kept.length);
  for (const [name, text] of kept) assert.deepEqual(raw(root, 'cat-file', 'blob', `HEAD:${name.slice('docs/design/'.length)}`), Buffer.from(text), name);
  assert.equal(git(root, 'show', 'HEAD~1:done/architecture.md'), 'there before', 'what the store held is a version of its own');

  const branch = moves(repo);
  assert.deepEqual(tree(repo, branch), tree(repo, 'HEAD').filter((line) => !line.includes('\tdocs/design/done/')), 'only that folder goes');
  assert.equal(git(repo, 'rev-parse', `${branch}^`), git(repo, 'rev-parse', `origin/${PILOT}`), 'on top of the history as it was');
  assert.deepEqual([git(repo, 'status', '--porcelain'), git(repo, 'rev-parse', 'HEAD')], before, "the user's checkout is as it was");

  const create = fake.calls.find((call) => call[1] === 'create');
  const said = (flag) => create[create.indexOf(flag) + 1];
  assert.equal(said('--base'), PILOT);
  assert.match(said('--title'), /\b1 finished run folder\b/);
  assert.match(said('--body'), /\b1 file left here names .*\b1 decision record\b/);
  assert.match(said('--body'), /old commits still hold/);
});

test('a bad copy removes nothing', (t) => {
  const repo = repository(t);
  const { dir } = planHome({ repo, slug: 'done', artefact: 'plans/done/architecture.md' });
  const hook = path.join(path.dirname(dir), '.git', 'hooks', 'pre-commit');
  put(hook, '#!/bin/sh\nprintf changed > done/notes.bin\ngit add done/notes.bin\n');
  fs.chmodSync(hook, 0o755);
  const fake = fakeGh([]);
  assert.throws(() => movePlans({ repo, deck, host: fake.host }), /docs\/design\/done\/notes\.bin does not read back equal/);
  assert.equal(moves(repo), '');
  assert.ok(!fake.calls.some((call) => call[1] === 'create'));
});

test('twice is safe', (t) => {
  const repo = repository(t);
  const prs = [];
  const fake = fakeGh(prs);
  movePlans({ repo, deck, host: fake.host });
  const branch = moves(repo);
  const head = branch.replace('origin/', '');

  // Stopped after the push: no PR yet, so the next run opens it on the branch already there.
  const again = movePlans({ repo, deck, host: fake.host });
  assert.deepEqual([again.pr, again.branch, moves(repo)], [{ number: 900 }, head, branch]);

  prs.push({ number: 7, state: 'OPEN', headRefName: head, isCrossRepository: true }, { number: 8, state: 'OPEN', headRefName: head });
  const creates = () => fake.calls.filter((call) => call[1] === 'create').length;
  const opened = creates();
  const third = movePlans({ repo, deck, host: fake.host });
  assert.deepEqual([third.moved, third.pr, creates()], [[], { number: 8 }, opened]);

  git(repo, 'push', '-q', 'origin', `${branch}:${PILOT}`); // merged
  prs.length = 0;
  const merged = movePlans({ repo, deck, host: fake.host });
  assert.deepEqual([merged.moved, merged.pr, creates()], [[], null, opened]);
});

test('a run that starts while the files are copied is left', (t) => {
  const repo = repository(t);
  let asked = 0;
  const starts = () => ((asked += 1) === 1 ? DECK : { ...DECK, items: [{ id: 'itm_9', kind: 'ticket', title: 'again', plan: { slug: 'done' } }] });
  const { moved, left, pr } = movePlans({ repo, deck: starts, host: fakeGh([]).host });
  assert.deepEqual([moved, pr, moves(repo)], [[], null, '']);
  assert.match(left.find((run) => run.slug === 'done').why, /itm_9/);
});

test('with no host the branch is left', (t) => {
  const repo = repository(t);
  git(repo, 'config', 'pilot.host', 'none');
  const said = [];
  const wrong = [];
  const plan = (...argv) => main(argv, { cwd: path.join(repo, 'docs'), log: (line) => said.push(line), error: (line) => wrong.push(line) });
  const file = path.join(STORE, 'deck.json');
  fs.rmSync(file, { force: true });
  assert.equal(plan('move'), 1, 'with no deck to ask, every run would look finished');
  assert.match(wrong[0], /no deck store/);

  put(file, JSON.stringify({ version: 4, seq: 0, items: [], runs: [], records: DECK.records }));
  const stored = fs.readFileSync(file, 'utf8');
  assert.equal(plan('move', '--dry-run'), 0, wrong[1]);
  assert.deepEqual([moves(repo), fs.existsSync(path.join(STORE, 'plans'))], ['', false], 'a dry run changes nothing');
  assert.ok(said.includes('would move done') && said.some((line) => line.startsWith('left live: ')) && said.some((line) => line.includes('**What changes**')), said.join('\n'));

  assert.equal(plan('move'), 0, wrong[1]);
  const branch = moves(repo);
  assert.match(branch, /^chore\/plan-move-[0-9a-f]+$/);
  assert.ok(said.at(-1).includes(branch) && said.includes('moved done'), said.join('\n'));
  assert.equal(git(path.join(repo, '..', 'origin.git'), 'for-each-ref', 'refs/heads/chore'), '', 'nothing is pushed');
  assert.deepEqual(movePlans({ repo, deck, host: null }), { moved: [], left: finishedRuns({ repo, deck }).live, pr: null, branch, text: null }, 'and again names it');
  assert.equal(fs.readFileSync(file, 'utf8'), stored, 'the deck is only read');
  for (const argv of [['move', 'done'], ['move', '-m', 'x'], ['dir', 'done', '--dry-run'], ['save', 'done', '--dry-run']]) assert.equal(plan(...argv), 2, argv.join(' '));
});

test('the suite needs no committed plan', (t) => {
  const names = git(ROOT, 'ls-files', '-z', '-co', '--exclude-standard').split('\0').filter((name) => name && fs.existsSync(path.join(ROOT, name)));
  const design = (name) => name.startsWith('docs/design/');
  const files = Object.fromEntries(names.filter((name) => !design(name)).map((name) => [name, fs.readFileSync(path.join(ROOT, name))]));
  const repo = clone(t, 'tree', { ...files, 'docs/design/done/architecture.md': 'the last one here' });
  const { branch } = movePlans({ repo, deck, host: null });
  git(repo, 'checkout', '-q', branch);
  assert.ok(!fs.existsSync(path.join(repo, 'docs', 'design')));
  fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(repo, 'node_modules'), 'junction');
  t.after(() => fs.rmSync(path.join(repo, 'node_modules'), { force: true, recursive: false }));
  const { NODE_TEST_CONTEXT: _, ...env } = process.env;
  const run = spawnSync(process.execPath, ['--test', 'deck/test/scratch-seed.test.mjs', 'deck/test/gate2-edge-rows.test.mjs', 'scripts/test/edge-cases.test.mjs', 'scripts/test/vocabulary-guard.test.mjs'], { cwd: repo, env, encoding: 'utf8', windowsHide: true });
  assert.equal(run.status, 0, run.stdout.slice(-4000) + run.stderr.slice(-1000));
  assert.match(run.stdout, /pass [1-9]/);
});

test('with no run remote a branch pushed to origin still holds its folder', (t) => {
  const repo = repository(t);
  git(repo, 'config', 'pilot.remote', 'none');
  git(repo, 'branch', PILOT);
  const origin = path.join(repo, '..', 'origin.git');
  git(origin, 'update-ref', 'refs/heads/feat/done', git(origin, 'commit-tree', 'main^{tree}', '-p', 'main', '-m', 'from another clone'));
  const { moved, left } = movePlans({ repo, deck, host: null, dryRun: true });
  assert.deepEqual(moved, []);
  assert.match(left.find((run) => run.slug === 'done').why, /origin\/feat\/done/);
});

test('an unfinished save is not taken for a version there is', (t) => {
  const repo = repository(t);
  const run = { repo, slug: 'done', artefact: 'plans/done/architecture.md' };
  put(planHome(run).file('architecture.md'), 'the plan\r\n');
  savePlan(run); // a move that stopped half-way: one file of four
  assert.deepEqual(movePlans({ repo, deck, host: null }).moved, ['done']);
  assert.equal(tree(path.dirname(planHome(run).dir), 'HEAD').length, 4);
});
