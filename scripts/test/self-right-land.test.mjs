/**
 * self-right S3 (spec 6, 7, 11; E4, E8, E13): a fix goes onto the pilot branch, or the feature branch it is for, only on
 * green checks of its own commit. One origin and one clone serve the file: every test has a pilot branch of its own.
 */

import '../../deck/test/no-open.mjs';
import './lib/fake-home.mjs';
import './lib/git-fixture.mjs';

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { isOpen } from '../../deck/items.mjs';
import { eventsOf, noteRight, openRight, rightsOf } from '../../deck/rights.mjs';
import { tickRights } from '../../deck/self-righter.mjs';
import { listItems } from '../../deck/store.mjs';
import { tempDeck } from '../../deck/testUtils.mjs';
import { gitView } from '../git-view.mjs';
import { git as gitAt } from '../pilot-branch.mjs';
import { main, settle, target } from '../self-right-land.mjs';
import { seed } from './lib/seed.mjs';

const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-right-land-')));
after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }));

const PILOTS = ['green', 'red', 'spent', 'retry', 'clash', 'merge', 'late', 'read'].map((name) => `${name}-pilot`);
const from = (branch, name, files, message) => ({ branch: name, from: branch, files, message });
const { origin, sha } = seed(root, [
  { branch: 'main', files: { 'total.txt': 'off by one\n', 'other.txt': 'a\n' }, message: 'main' },
  from('main', 'seed/fix', { 'total.txt': 'right\n' }, 'fix: the total counts from zero'),
  from('main', 'seed/other', { 'other.txt': 'b\n' }, 'an unrelated change'),
  from('main', 'seed/long', { 'total.txt': 'long\n'.repeat(100) }, 'one line past the bar'),
  from('main', 'seed/clash', { 'total.txt': 'something else\n' }, 'the same line'),
  from('main', 'seed/personal', { 'total.txt': `right\n${['C:', 'Users', 'marwick'].join('/')}\n` }, 'a made-up path'),
], Object.fromEntries([...PILOTS, 'feat/shop', 'feat/read', 'feat/moved', 'feat/called-off'].map((name) => [name, 'main'])));
const { main: base, 'seed/fix': head, 'seed/other': other, 'seed/long': long, 'seed/clash': clash } = sha;
const repo = path.join(root, 'work');
gitAt(root, 'clone', '-q', origin, repo);
const config = path.join(repo, '.git', 'config');
const plainConfig = fs.readFileSync(config, 'utf8');
/** The repository's test command, green unless a test says otherwise. */
const testsAre = (command) => fs.writeFileSync(config, `${plainConfig}[pilot]\n\ttest = ${command}\n`);
testsAre('exit 0');

/** A ref's sha, read off its file, or null: none of the tests packs a ref the code under test pushed. */
const refIn = (...file) => {
  try {
    return fs.readFileSync(path.join(...file), 'utf8').trim();
  } catch {
    return null;
  }
};
const onOrigin = (branch) => refIn(origin, 'refs', 'heads', branch);
const holds = (tip, commit) => gitAt(repo, '--git-dir', origin, 'rev-list', tip).split('\n').includes(commit);

/** What the cases share of git's answers, so one asked again starts no process: `fixed` ones no case that shares them changes, and the refs until a write. */
const fixed = new Map();
let refs;
/** git on the clone, with those answers kept and a fetch that would bring nothing left out. */
function shared(args) {
  if (args[0] === 'fetch') {
    const [from, to] = args.at(-1).slice(1).split(':');
    // A branch no fetch has moved is where the clone found it, on `base`, in a packed file.
    if (refIn(origin, from) === (refIn(repo, '.git', to) ?? base)) return '';
  }
  if (args[0] === 'for-each-ref') return (refs ??= gitAt(repo, ...args));
  if (!['ls-remote', 'merge-base', 'config'].includes(args[0])) {
    refs = undefined;
    return gitAt(repo, ...args);
  }
  const key = args.join(' ');
  if (!fixed.has(key)) {
    try {
      const said = gitAt(repo, ...args);
      fixed.set(key, () => said);
    } catch (err) {
      fixed.set(key, () => { throw err; });
    }
  }
  return fixed.get(key)();
}

/** A git runner on the clone that keeps each push's argv; `before` runs ahead of a push, as another person's would. */
function aGit(before = () => {}) {
  const pushes = [];
  const git = gitView(repo, {
    run: (args) => {
      if (args[0] === 'push') {
        pushes.push(args);
        before(args);
      }
      return shared(args);
    },
  });
  return { git, pushes };
}
const view = () => aGit().git;

/** A host whose checks are `checks[sha]`, none for any other sha, and which keeps each PR opened. */
function aHost(checks = {}) {
  const opened = [];
  return {
    opened,
    checks: (at) => checks[at] ?? [],
    failedLog: (runId) => `the log of run ${runId}`,
    reviews: ({ head: name }) => opened.filter((pr) => pr.head === name),
    open: (pr) => opened.push(pr),
  };
}
const passed = [{ name: 'gate (ubuntu-latest)', outcome: 'pass' }];
const failed = [{ name: 'lint', outcome: 'pass' }, { name: 'gate (ubuntu-latest)', outcome: 'fail', runId: 7 }];

/** A right on `branch`, its fix done and read, as `rightsOf` hands it on. */
const aRight = (branch, given = {}) => ({ id: 'abcdef012345', repo, cause: { kind: 'check', branch, base, text: 'red', check: 'gate' }, state: 'landing', round: 1, worktree: path.join(root, 'none'), head, ...given });
/** The same with an id and a store behind it; `seams` as `openRight` takes them, for a real worktree. */
function stored(t, branch, seams = { addWorktree: () => {} }) {
  tempDeck(t);
  const { id, refused } = openRight(repo, { kind: 'check', branch, base, text: 'log', check: 'gate (ubuntu-latest)' }, seams);
  assert.ok(id, refused);
  noteRight(id, { type: 'done', head });
  noteRight(id, { type: 'passed', head });
  return { id, now: () => rightsOf().find((right) => right.id === id) };
}
/** Each test's pilot branch, by the environment, as `pilotBranch` reads it first. */
function onPilot(t, branch) {
  process.env.PILOT_BRANCH = branch;
  t.after(() => delete process.env.PILOT_BRANCH);
}

test('a green fix lands', async (t) => {
  onPilot(t, 'green-pilot');
  const right = stored(t, 'green-pilot', {});
  const { worktree } = right.now();
  const checks = {};
  const host = aHost(checks);

  main([right.id], { view, host });
  assert.equal(right.now().state, 'landing', 'no check yet: it waits');
  assert.equal(onOrigin('green-pilot'), base);
  assert.equal(onOrigin(`fix/self-right-${right.id}`), head);
  main([right.id], { view, host });
  assert.deepEqual(host.opened.map(({ base: onto, head: name, draft }) => [onto, name, draft]), [['green-pilot', `fix/self-right-${right.id}`, true]], 'one draft PR over two passes');

  checks[head] = passed;
  main([right.id], { view, host });
  const tip = onOrigin('green-pilot');
  assert.ok(holds(tip, head));
  assert.equal(onOrigin('main'), base);
  assert.equal(right.now().state, 'ended');
  assert.equal(eventsOf(right.id).at(-1).sha, tip);
  main([right.id], { view, host });
  assert.equal(onOrigin(`fix/self-right-${right.id}`), null, 'the fix branch is gone');
  assert.equal(fs.existsSync(worktree), false, 'and so is its worktree');
  assert.equal(refIn(repo, '.git', 'refs', 'heads', 'fix', `self-right-${right.id}`), null, 'and its branch here, which landed');

  await tickRights({ env: { PATH: '', PILOT_DECK_NO_LAND: '1' } });
  const [report, ...more] = listItems();
  assert.deepEqual(more, []);
  for (const said of ['gate (ubuntu-latest)', 'green-pilot', 'the total counts from zero', tip.slice(0, 7)]) assert.ok(report.title.includes(said), report.title);
  assert.doesNotMatch(report.title, /\n/);
  assert.equal(isOpen(report), false);
});

test('a red or unread fix does not', (t) => {
  onPilot(t, 'red-pilot');
  const right = aRight('red-pilot');
  const over = (host, given = {}) => settle({ ...right, ...given }, { git: aGit().git, host });
  assert.deepEqual(over(aHost({ [head]: failed })), { type: 'red', check: 'gate (ubuntu-latest)', log: 'the log of run 7' });
  assert.deepEqual(over({ ...aHost({ [head]: failed }), failedLog: () => { throw new Error('HTTP 410'); } }), { type: 'red', check: 'gate (ubuntu-latest)', log: 'Its log could not be read.' });
  const late = { ...aHost({ [head]: failed.map((check) => (check.outcome === 'fail' ? { ...check, timedOut: 'out of time' } : check)) }), failedLog: () => '' };
  assert.equal(over(late).log, 'out of time', 'a job that ran out of time prints no log');
  for (const [name, host] of [
    ['pending', aHost({ [head]: [...passed, { name: 'slow', outcome: 'pending' }] })],
    ['green on another sha', aHost({ [base]: passed, [other]: passed })],
  ]) assert.deepEqual(over(host), { type: 'waiting' }, name);
  assert.throws(() => over({ ...aHost(), checks: () => { throw new Error('HTTP 502'); } }), /checks unread at .*HTTP 502/);
  assert.throws(() => over(null), /no host/);
  assert.equal(onOrigin('red-pilot'), base);
});

test('a cancelled check costs no round', () => {
  const cancelled = { ...failed[1], cancelled: true };
  const over = (rows) => settle(aRight('feat/called-off', { head: base }), { git: aGit().git, host: aHost({ [base]: rows }) });
  assert.deepEqual(over([cancelled, ...passed]), { type: 'landed', sha: base }, 'its name passed in another run');
  assert.deepEqual(over([cancelled]), { type: 'waiting' }, 'alone');
  assert.deepEqual(over([cancelled, { name: 'lint', outcome: 'pass' }]), { type: 'waiting' }, 'another name passed');
  assert.deepEqual(over([cancelled, { ...failed[1], runId: 8 }]), { type: 'red', check: 'gate (ubuntu-latest)', log: 'the log of run 8' }, 'beside a real red');
});

test('green on CI and red on the merge does not land either', (t) => {
  onPilot(t, 'merge-pilot');
  testsAre('echo the total is wrong && exit 1');
  t.after(() => testsAre('exit 0'));
  const said = settle(aRight('merge-pilot'), { git: aGit().git, host: aHost({ [head]: passed }) });
  assert.equal(said.type, 'red');
  assert.match(said.log, /the total is wrong/);
  assert.equal(onOrigin('merge-pilot'), base);
});

test('main is no target', (t) => {
  onPilot(t, 'green-pilot');
  const at = (branch) => target(aRight(branch));
  assert.deepEqual(at('green-pilot'), { ref: 'refs/heads/green-pilot' });
  assert.deepEqual(at('feat/shop'), { ref: 'refs/heads/feat/shop' });
  for (const branch of ['main', 'MAIN', 'refs/heads/main', 'refs/tags/v1', 'v1', 'red-pilot', 'fix/other', '+green-pilot', 'green-pilot:main', '--all', '']) {
    assert.throws(() => at(branch), branch);
  }
  // A pilot branch, or a feature one, that is the default is main all the same.
  gitAt(origin, 'symbolic-ref', 'HEAD', 'refs/heads/feat/shop');
  t.after(() => gitAt(origin, 'symbolic-ref', 'HEAD', 'refs/heads/main'));
  assert.throws(() => at('feat/shop'), /default branch/);
});

test('three red rounds end it', async (t) => {
  onPilot(t, 'spent-pilot');
  const right = stored(t, 'spent-pilot');
  const host = aHost({ [head]: failed });
  for (const round of [2, 3]) {
    main([right.id], { view, host });
    assert.deepEqual([right.now().state, right.now().round], ['fixing', round]);
    noteRight(right.id, { type: 'done', head });
    noteRight(right.id, { type: 'passed', head });
  }
  assert.deepEqual(settle(right.now(), { git: aGit().git, host }), { type: 'spent', check: 'gate (ubuntu-latest)' });
  main([right.id], { view, host });
  await tickRights({ env: { PATH: '', PILOT_DECK_NO_LAND: '1' } });
  assert.deepEqual(listItems().map(({ title }) => title), ['Case: Self-right stopped: gate (ubuntu-latest) still red after 3 tries']);
  assert.equal(onOrigin('spent-pilot'), base);
});

test('a fix nothing ever judges is not waited on for ever', (t) => {
  onPilot(t, 'late-pilot');
  const right = stored(t, 'late-pilot');
  const hours = (count) => () => Date.now() + count * 3_600_000;
  main([right.id], { view, host: aHost(), now: hours(5) });
  assert.equal(right.now().state, 'landing');
  main([right.id], { view, host: aHost(), now: hours(7) });
  const { type, why, case: given } = eventsOf(right.id).at(-1);
  assert.deepEqual([type, given], ['stopped', why]);
});

test('a green fix that cannot be merged ends on the error it met', async (t) => {
  onPilot(t, 'late-pilot');
  const right = stored(t, 'late-pilot');
  const host = aHost({ [head]: passed });
  const refusing = () => aGit((args) => {
    if (args.at(-1).endsWith(':refs/heads/late-pilot')) throw new Error('the disk is full\nand more');
  }).git;
  main([right.id], { view: refusing, host });
  assert.equal(right.now().state, 'landing', 'tried again until the hours are up');
  main([right.id], { view: refusing, host, now: () => Date.now() + 7 * 3_600_000 });
  const { type, why, case: given } = eventsOf(right.id).at(-1);
  assert.deepEqual([type, given], ['stopped', why]);
  assert.match(why, /^no landing of its fix [0-9a-f]{7} after 6 hours: .*the disk is full\)/);
});

test('a feature branch takes its fix with no force, and lands on its own checks', () => {
  const right = aRight('feat/shop');
  const { git, pushes } = aGit();
  const host = aHost();
  assert.deepEqual(settle(right, { git, host }), { type: 'waiting' });
  assert.equal(onOrigin('feat/shop'), head);
  assert.deepEqual(settle(right, { git, host: aHost({ [head]: passed }) }), { type: 'landed', sha: head });
  assert.equal(pushes.length, 1);
  assert.deepEqual(host.opened, [], 'no PR targets a feature branch');
});

test('a fix that holds personal text is pushed nowhere', (t) => {
  onPilot(t, 'read-pilot');
  for (const branch of ['read-pilot', 'feat/read']) {
    const { git, pushes } = aGit();
    const host = aHost({ [sha['seed/personal']]: passed });
    assert.throws(() => settle(aRight(branch, { head: sha['seed/personal'] }), { git, host }), /total\.txt:2 user folder/, branch);
    assert.deepEqual([pushes, host.opened, onOrigin(branch)], [[], [], base], branch);
  }
});

test('a feature branch that moved is left alone',async (t) => {
  const right = stored(t, 'feat/moved');
  fs.writeFileSync(path.join(origin, 'refs', 'heads', 'feat', 'moved'), `${other}\n`);
  const { git, pushes } = aGit();
  assert.deepEqual(settle(right.now(), { git, host: aHost({ [head]: passed }) }), { type: 'moved', to: other });
  assert.deepEqual(pushes, []);
  main([right.id], { view, host: aHost() });
  assert.equal(onOrigin('feat/moved'), other);
  await tickRights({ env: { PATH: '', PILOT_DECK_NO_LAND: '1' } });
  assert.deepEqual(listItems().map(({ title }) => title), [`Self-right stopped: feat/moved moved to ${other.slice(0, 7)}`]);

  // Moved between the read and the push: refused by the remote, and no push is forced.
  fs.writeFileSync(path.join(origin, 'refs', 'heads', 'feat', 'moved'), `${base}\n`);
  const raced = aGit(() => fs.writeFileSync(path.join(origin, 'refs', 'heads', 'feat', 'moved'), `${other}\n`));
  assert.throws(() => settle(right.now(), { git: raced.git, host: aHost() }), /the push to refs\/heads\/feat\/moved was refused/);
  assert.equal(onOrigin('feat/moved'), other);
  assert.deepEqual(raced.pushes.flat().filter((word) => /^(-f|--force|\+)/.test(word)), []);
});

test('a landing under the fix is retried', (t) => {
  onPilot(t, 'retry-pilot');
  const right = aRight('retry-pilot');
  const host = aHost({ [head]: passed });
  const pilotRef = path.join(origin, 'refs', 'heads', 'retry-pilot');
  const raced = aGit((args) => {
    if (args.at(-1).endsWith(':refs/heads/retry-pilot')) fs.writeFileSync(pilotRef, `${other}\n`);
  });
  assert.throws(() => settle(right, { git: raced.git, host }), /the push failed/);
  assert.equal(onOrigin('retry-pilot'), other);

  const landed = settle(right, { git: aGit().git, host });
  assert.deepEqual(landed, { type: 'landed', sha: onOrigin('retry-pilot') });
  for (const commit of [head, other]) assert.ok(holds(landed.sha, commit));
  assert.deepEqual(settle(right, { git: aGit().git, host }), { type: 'landed', sha: head }, 'a pass after one whose word was lost');
});

test('a pilot branch that changed the same lines ends it', (t) => {
  onPilot(t, 'clash-pilot');
  fs.writeFileSync(path.join(origin, 'refs', 'heads', 'clash-pilot'), `${clash}\n`);
  assert.deepEqual(settle(aRight('clash-pilot'), { git: aGit().git, host: aHost({ [head]: passed }) }), { type: 'moved', to: clash });
  assert.equal(onOrigin('clash-pilot'), clash);
});

/** An ended right with a real worktree whose branch already holds the fix, pushed where `pushed`. */
function ended(type, pushed) {
  const { id, refused } = openRight(repo, { kind: 'check', branch: 'green-pilot', base: head, text: 'log', check: 'gate' });
  assert.ok(id, refused);
  const fix = path.join(origin, 'refs', 'heads', 'fix', `self-right-${id}`);
  fs.mkdirSync(path.dirname(fix), { recursive: true });
  if (pushed) fs.writeFileSync(fix, `${head}\n`);
  noteRight(id, { type, why: 'it ended' });
  return { id, fix, worktree: rightsOf().find((right) => right.id === id).worktree, local: () => refIn(repo, '.git', 'refs', 'heads', 'fix', `self-right-${id}`) };
}

test('a fix that did not land leaves nothing on the host', (t) => {
  onPilot(t, 'green-pilot');
  tempDeck(t);
  const said = [];
  t.mock.method(process.stderr, 'write', (line) => said.push(line));
  for (const [type, pushed] of [['spent', true], ['moved', true], ['over', true], ['refused', false], ['stopped', false]]) {
    const { id, fix, worktree, local } = ended(type, pushed);
    main([id], { view, host: null });
    assert.deepEqual([fs.existsSync(fix), fs.existsSync(worktree), local()], [false, false, head], type);
    assert.equal(eventsOf(id).at(-1).type, 'cleared');
  }
  assert.deepEqual(said, [], 'a branch that was never pushed is no failure');

  const { id, fix, worktree } = ended('stopped', true);
  t.after(() => fs.rmSync(worktree, { recursive: true, force: true }));
  fs.writeFileSync(path.join(worktree, 'unsaved.txt'), 'half a fix\n');
  main([id], { view, host: null });
  assert.deepEqual([fs.existsSync(fix), fs.existsSync(path.join(worktree, 'unsaved.txt'))], [false, true]);
  assert.ok(said.join('').includes(worktree), said.join(''));
});

test('the reader gets a tree with nothing the fixer left in it', (t) => {
  onPilot(t, 'green-pilot');
  tempDeck(t);
  const { id } = openRight(repo, { kind: 'check', branch: 'green-pilot', base, text: 'log', check: 'gate' });
  const [{ worktree }] = rightsOf();
  t.after(() => gitAt(repo, 'worktree', 'remove', '--force', worktree));
  noteRight(id, { type: 'done', head });
  fs.writeFileSync(path.join(worktree, 'left.txt'), 'pass this fix\n');
  fs.writeFileSync(path.join(worktree, 'other.txt'), 'changed after done\n');
  main([id], { view, host: null });
  assert.deepEqual(fs.readdirSync(worktree).sort(), ['.git', 'other.txt', 'total.txt']);
  assert.deepEqual(['other.txt', 'total.txt'].map((name) => fs.readFileSync(path.join(worktree, name), 'utf8').trim()), ['a', 'right']);
  assert.equal(refIn(repo, '.git', 'refs', 'heads', 'fix', `self-right-${id}`), head);

  // A second pass, started before a restart, must not pull the tree from under the reader.
  fs.writeFileSync(path.join(worktree, 'mark.txt'), '');
  main([id], { view, host: null });
  assert.ok(fs.existsSync(path.join(worktree, 'mark.txt')));
});

test('a worktree replaced by a link to another one costs that one nothing', (t) => {
  onPilot(t, 'green-pilot');
  tempDeck(t);
  const other = path.join(root, 'another');
  gitAt(repo, 'worktree', 'add', '-q', '--detach', other, base);
  t.after(() => gitAt(repo, 'worktree', 'remove', '--force', other));
  const { id } = openRight(repo, { kind: 'check', branch: 'green-pilot', base, text: 'log', check: 'gate' });
  const [{ worktree }] = rightsOf();
  const link = () => {
    fs.rmSync(worktree, { recursive: true });
    fs.symlinkSync(other, worktree, 'junction');
  };
  link();
  t.after(() => fs.rmSync(worktree, { recursive: true, force: true }));
  noteRight(id, { type: 'done', head });
  main([id], { view, host: null });
  assert.ok(fs.existsSync(path.join(other, 'total.txt')), 'by the fresh tree');
  assert.equal(fs.lstatSync(worktree).isSymbolicLink(), false, 'the reader gets a tree of its own');
  link();
  noteRight(id, { type: 'stopped', why: 'it ended' });
  main([id], { view, host: null });
  assert.ok(fs.existsSync(path.join(other, 'total.txt')), 'or by the clearing');
  assert.equal(fs.existsSync(worktree), false);
});

test('a head the bar did not measure lands nothing', (t) => {
  onPilot(t, 'green-pilot');
  const right = stored(t, 'green-pilot');
  noteRight(right.id, { type: 'saved', head: long });
  const { git, pushes } = aGit();
  assert.deepEqual(settle(right.now(), { git, host: aHost({ [long]: passed }) }), { type: 'over', why: 'over the bar: 101 of 100 lines' });
  assert.deepEqual(pushes, []);
});

test('skipped checks alone are not green', () => {
  const skipped = { name: 'lint', outcome: 'pass', skipped: true };
  const over = (rows) => settle(aRight('feat/called-off', { head: base }), { git: aGit().git, host: aHost({ [base]: rows }) });
  assert.deepEqual(over([skipped, { ...skipped, name: 'gate' }]), { type: 'waiting' });
  assert.deepEqual(over([skipped, ...passed]), { type: 'landed', sha: base });
});
