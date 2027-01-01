/**
 * self-right S4 (spec 2, 11, 12; E1, E2, E3, E11): one scan of a repository's branches for red CI, and the deck's clock
 * over it. The host, git and the child's start are stubs; each test takes its own store.
 */

import '../../deck/test/no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { setPause } from '../../deck/deck-pause.mjs';
import { isOpen } from '../../deck/items.mjs';
import { dropOldRights, noteRight, openRight, rightsOf } from '../../deck/rights.mjs';
import { tickRights } from '../../deck/self-righter.mjs';
import { listItems, registerRun, setSlices } from '../../deck/store.mjs';
import { postStored, shapedTicketBody, tempDeck } from '../../deck/testUtils.mjs';
import { heldBranch, redBranches, scan, tickScan } from '../self-right-scan.mjs';

const [SHA, NEXT, LATER] = ['a', 'b', 'c'].map((digit) => digit.repeat(40));
const FEAT = 'feat/totals';
const HOUR = 60 * 60_000;
const NOW = Date.parse('2026-12-24T12:00:00.000Z');
const RED = [{ name: 'gate (ubuntu-latest)', outcome: 'fail', runId: 71 }];
const GREEN = [{ name: 'gate (ubuntu-latest)', outcome: 'pass' }];

/** A repository whose pilot branch `ann-pilot` is green and whose `feat/totals` has an open PR at `state.sha`. */
function aRepo(t, given = {}) {
  tempDeck(t);
  const saved = process.env.PILOT_BRANCH;
  process.env.PILOT_BRANCH = 'ann-pilot';
  t.after(() => {
    if (saved === undefined) delete process.env.PILOT_BRANCH;
    else process.env.PILOT_BRANCH = saved;
  });
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-scan-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }));
  const repo = path.join(root, 'repo');
  const pilotSha = 'e'.repeat(40);
  const state = { sha: SHA, checks: RED, now: NOW, reviews: undefined, items: [], records: [], ...given };
  const reruns = [];
  const logged = [];
  const host = {
    reviews: ({ mine }) => (state.reviews ?? [{ head: FEAT, headSha: state.sha, crossRepo: false }]).filter(({ another }) => !(mine && another)),
    checks: (sha) => {
      if (state.checks instanceof Error) throw state.checks;
      return sha === pilotSha ? GREEN : state.checks;
    },
    rerunFailed: (runId) => reruns.push(runId),
    failedLog: () => 'not ok 1 - the total is off by one',
  };
  const git = ([verb, ...rest]) => {
    if (verb === 'config') throw Object.assign(new Error('unset'), { status: 1 });
    if (verb === 'fetch') return '';
    return rest.at(-1).includes('ann-pilot') ? pilotSha : state.sha;
  };
  const open = (dir, cause) => openRight(dir, cause, { addWorktree: ({ worktree }) => fs.mkdirSync(worktree, { recursive: true }) });
  const pass = () => scan(repo, { host, git, open, items: state.items, records: state.records, now: () => state.now, log: (line) => logged.push(line) });
  /** One pass, then the next the clock makes: the re-run, then what follows it. */
  const twice = () => {
    pass();
    state.now += 5 * 60_000;
    pass();
  };
  return { repo, host, git, state, reruns, logged, pass, twice };
}

/** A right on `check` that landed `hours` before NOW, its fix now the branch's past. */
function landed(repo, hours) {
  const at = new Date(NOW - hours * HOUR).toISOString();
  const { id } = openRight(repo, { kind: 'check', branch: FEAT, base: SHA, check: RED[0].name, checks: [RED[0].name], text: 'red' }, { addWorktree() {} });
  noteRight(id, { type: 'landed', sha: NEXT, at });
  noteRight(id, { type: 'ended', line: 'Self-right: fixed', at });
}

const running = (repo) => rightsOf(repo).filter((right) => right.state !== 'ended');

test('a red branch is re-run once, then a right opens', (t) => {
  const { repo, state, reruns, pass } = aRepo(t);
  pass();
  assert.deepEqual([reruns, rightsOf(repo)], [[71], []]);
  pass();
  assert.deepEqual([reruns, rightsOf(repo)], [[71], []], 'the host may not show the re-run yet');
  state.now += 5 * 60_000;
  pass();
  assert.deepEqual(reruns, [71]);
  assert.deepEqual(rightsOf(repo).map(({ cause }) => cause), [{ kind: 'check', branch: FEAT, base: SHA, check: 'gate (ubuntu-latest)', checks: ['gate (ubuntu-latest)'], text: 'not ok 1 - the total is off by one' }]);
  pass();
  noteRight(rightsOf(repo)[0].id, { type: 'stopped', why: 'it does not reproduce' });
  pass();
  assert.deepEqual([reruns.length, rightsOf(repo).length], [1, 1], 'neither again on the same commit, its right running or ended');
});

test('a re-run the host refuses is said, and the right still opens', (t) => {
  const { repo, host, logged, twice } = aRepo(t);
  host.rerunFailed = () => { throw new Error('This workflow run cannot be retried'); };
  twice();
  assert.match(logged.join('\n'), /cannot be retried/);
  assert.equal(running(repo).length, 1);
});

test('a run still going is left to finish', (t) => {
  const { repo, reruns, twice } = aRepo(t, { checks: [...RED, { name: 'gate (windows-latest)', outcome: 'pending' }] });
  twice();
  assert.deepEqual([reruns, rightsOf(repo)], [[], []]);
});

test('a job that ran out of time opens a right that says so, its log being empty', (t) => {
  const { repo, host, twice } = aRepo(t, { checks: [{ ...RED[0], timedOut: 'The job has exceeded the maximum execution time of 45m0s' }] });
  host.failedLog = () => '';
  twice();
  assert.equal(running(repo)[0].cause.text, 'gate (ubuntu-latest): The job has exceeded the maximum execution time of 45m0s');
});

test('a cancelled job is no break', async (t) => {
  const cancelled = { ...RED[0], runId: 72, cancelled: true };
  const { repo, state, reruns, pass, twice } = aRepo(t, { checks: [cancelled, ...GREEN] });
  twice();
  state.checks = [cancelled];
  twice();
  assert.deepEqual([reruns, rightsOf(repo)], [[], []], 'beside a pass, and alone');
  state.checks = RED;
  pass();
  state.checks = [cancelled, ...GREEN];
  pass();
  await tickRights({ env: {}, log: assert.fail });
  assert.match(listItems()[0].title, /was flaky/, 'nor does it hide a green re-run');
});

test('a flaky check leaves its line', async (t) => {
  const { repo, state, pass } = aRepo(t);
  pass();
  state.checks = GREEN;
  pass();
  pass();
  assert.equal(running(repo).length, 0);
  await tickRights({ env: {}, log: assert.fail });
  assert.deepEqual(listItems().map(({ title }) => title), [`Self-right: gate (ubuntu-latest) was flaky on ${FEAT}, green on a re-run`]);
  assert.equal(isOpen(listItems()[0]), false);
});

test("a held branch is its crew's", (t) => {
  const { host, git, repo } = aRepo(t);
  const ticket = (given) => ({ id: 'itm_1', kind: 'ticket', repo, ...given });
  const granted = { branch: 'design/totals', grantedAt: '2026-12-24T00:00:00.000Z' };
  const press = { id: 'itm_2', kind: 'gate2', repo, ticket: 'itm_1', options: ['Sign off', 'Not yet'], replies: [{ from: 'user', body: 'Sign off' }] };
  const records = [{ branch: FEAT, ticket: 'itm_1' }];
  const red = (items, given = records) => redBranches({ host, git, items, records: given, rights: [] }).map(({ branch }) => branch);

  assert.deepEqual(redBranches({ host, git, items: [], records, rights: [] }), [{ branch: FEAT, sha: SHA, check: RED[0].name, checks: [RED[0].name], runId: 71 }]);
  assert.deepEqual(red([ticket({ state: 'yellow', plan: granted })]), [], 'a co-pilot');
  assert.deepEqual(red([ticket({ state: 'green', plan: granted })]), [], 'QA');
  assert.deepEqual(red([ticket({ state: 'green', plan: granted }), press]), [], 'a landing');
  assert.deepEqual(red([ticket({ state: 'red' })]), [], 'an architect, or a build with no signed plan');
  assert.deepEqual(red([ticket({ state: 'yellow', plan: { ...granted, branch: FEAT } })], []), [], 'by its plan, before any record');

  assert.equal(heldBranch([ticket({ state: 'yellow', plan: { branch: FEAT } })], records, FEAT), false, 'signed, and no co-pilot yet');
  assert.equal(heldBranch([ticket({ state: 'yellow', plan: granted, paused: { question: 'itm_3' } })], records, FEAT), false, 'paused');
  assert.equal(heldBranch([ticket({ state: 'closed', resolvedAt: '2026-12-24T00:00:00.000Z' })], records, FEAT), false, 'closed');
  assert.equal(heldBranch([ticket({ state: 'green', plan: granted })], records, 'feat/other'), false, 'another branch');
});

test('a ticket posted from a worktree holds its branch, by its plan or by the run record filed there', (t) => {
  const { repo, host, git, reruns } = aRepo(t);
  const worktree = `${repo}-feature`;
  fs.mkdirSync(worktree);
  fs.writeFileSync(path.join(worktree, '.git'), `gitdir: ${repo}/.git/worktrees/feature\n`);
  const post = (branch) => postStored({ kind: 'ticket', title: 'Totals', body: shapedTicketBody(), repo: worktree, state: 'red', plan: { sliceCount: 3, branch, surface: false } });
  const { id: ticket } = post('feat/other');
  setSlices(registerRun({ repo: worktree, pid: process.pid }).id, [], undefined, { slug: 'totals', ticket, branch: FEAT });
  scan(repo, { host, git, log: assert.fail });
  assert.deepEqual(reruns, [], 'by its record');
  setSlices(registerRun({ repo: worktree, pid: process.pid }).id, [], undefined, { slug: 'totals', ticket, branch: 'feat/other' });
  post(FEAT);
  scan(repo, { host, git, log: assert.fail });
  assert.deepEqual(reruns, []);
});

test('only the pilot branch and an open feature PR of this repository are read', (t) => {
  const review = (head, crossRepo = false) => ({ head, headSha: SHA, crossRepo });
  const { host, git } = aRepo(t, { reviews: [review('slice/totals-s1'), review('design/totals'), review('fix/self-right-1'), review('main'), review('feat/forked', true)] });
  const read = [];
  host.checks = (sha) => { read.push(sha); return RED; };
  assert.deepEqual(redBranches({ host, git, items: [], rights: [] }).map(({ branch }) => branch), ['ann-pilot']);
  assert.equal(read.length, 1);
});

test("another author's red pull request is left alone", (t) => {
  const { repo, reruns, twice } = aRepo(t, { reviews: [{ head: FEAT, headSha: SHA, crossRepo: false, another: true }] });
  twice();
  assert.deepEqual([reruns, rightsOf(repo)], [[], []]);
});

test('the same check red within 24 hours is a case', async (t) => {
  const { repo, state, twice } = aRepo(t, { sha: NEXT });
  landed(repo, 23);
  twice();
  twice();
  assert.equal(running(repo).length, 0);
  state.sha = LATER;
  twice();
  assert.equal(running(repo).length, 0, 'a push within the day finds the case already with the analyst');
  const spawn = () => assert.fail('no agent');
  await tickRights({ env: {}, spawn, log: assert.fail });
  const cases = listItems().filter(isOpen);
  assert.equal(cases.length, 1);
  assert.match(cases[0].title, /^Case: /);
});

test('a run is matched by any check it failed, in whatever order the host lists them', (t) => {
  const windows = { ...RED[0], name: 'gate (windows-latest)' };
  const { repo, state, pass, twice } = aRepo(t, { checks: [windows, ...RED] });
  twice();
  noteRight(rightsOf(repo)[0].id, { type: 'stopped', why: 'it does not reproduce' });
  state.checks = [...RED, windows];
  pass();
  assert.equal(rightsOf(repo).length, 1, 'no second right on the commit');
  state.sha = NEXT;
  state.checks = [{ ...windows, runId: 72 }, { ...RED[0], runId: 72 }];
  pass();
  state.checks = [{ ...RED[0], outcome: 'pass' }, { ...windows, outcome: 'pending' }];
  pass();
  assert.equal(rightsOf(repo).length, 1, 'one job green is no flake while the other still runs');
});

test('the same check red after 24 hours is a new right', (t) => {
  const { repo, twice } = aRepo(t, { sha: NEXT });
  landed(repo, 25);
  twice();
  assert.deepEqual(running(repo).map(({ cause }) => cause.base), [NEXT]);
});

test('an unread host is not red', (t) => {
  const { repo, reruns, logged, twice } = aRepo(t, { checks: new Error('HTTP 502') });
  twice();
  assert.ok(logged.some((line) => line.startsWith(`self-right: checks unread at ${SHA.slice(0, 7)}`)), logged.join('\n'));
  assert.deepEqual([reruns, rightsOf(repo)], [[], []]);
});

/** `tickScan` with a stub start, on a deck that knows two repositories. */
function aClock(t) {
  tempDeck(t);
  // The scan remembers which repositories it is scanning, so each test names its own.
  const root = path.join(os.tmpdir(), `scan-${crypto.randomUUID()}`);
  const repos = ['one', 'two'].map((name) => path.join(root, name));
  for (const repo of [...repos, repos[0]]) registerRun({ repo, pid: process.pid, session: `s-${path.basename(repo)}` });
  const started = [];
  const logged = [];
  const spawn = (command, args) => {
    const child = Object.assign(new EventEmitter(), { stderr: new EventEmitter(), killed: 0, kill() { child.killed += 1; } });
    child.stderr.setEncoding = () => {};
    started.push({ repo: args.at(-1), child });
    return child;
  };
  const tick = (given = {}) => tickScan({ spawn, env: {}, log: (line) => logged.push(line), ...given });
  return { repos, started, logged, tick };
}

test('paused or on a scratch deck it stays quiet', async (t) => {
  const { repos, started, logged, tick } = aClock(t);
  setPause(true, 'user');
  await tick();
  setPause(false, 'user');
  await tick({ scratch: true });
  await tick({ scratch: true, env: { PILOT_SELF_RIGHT: '1' } });
  await tick({ scratch: true, env: { PILOT_SELF_RIGHT_BRANCH: FEAT } });
  assert.equal(started.length, 0);
  await tick();
  assert.deepEqual(started.map(({ repo }) => repo).sort(), repos, 'the first tick runs one child per repository');
  await tick();
  assert.equal(started.length, 2, 'none beside one still running');
  started[0].child.stderr.emit('data', 'self-right: checks unread');
  started[0].child.stderr.emit('data', ` at aaaaaaa\n`);
  started[0].child.emit('close', 0, null);
  assert.deepEqual(logged.filter((line) => line.includes('unread')), ['[deck] self-right: checks unread at aaaaaaa']);
  await tick();
  assert.deepEqual(started.slice(2).map(({ repo }) => repo), [started[0].repo]);
});

test('a scan still running ends with the deck, since it opens the deck\'s store', async (t) => {
  const { started, tick } = aClock(t);
  const before = process.listeners('exit');
  await tick();
  started[0].child.emit('close', 0, null);
  for (const listener of process.listeners('exit').filter((one) => !before.includes(one))) listener();
  assert.deepEqual(started.map(({ child }) => child.killed), [0, 1]);
});

test('a session in a worktree has its repository scanned, once', async (t) => {
  const { started, repos: [repo], tick } = aClock(t);
  const worktree = `${repo}-feature`;
  t.after(() => fs.rmSync(path.dirname(repo), { recursive: true, force: true }));
  fs.mkdirSync(worktree, { recursive: true });
  fs.writeFileSync(path.join(worktree, '.git'), `gitdir: ${repo}/.git/worktrees/feature\n`);
  registerRun({ repo: worktree, pid: process.pid, session: 's-worktree' });
  await tick();
  assert.deepEqual(started.map((child) => path.basename(child.repo)).sort(), ['one', 'two']);
});

test('a scratch deck scans the one branch it is given', async (t) => {
  const { started, tick } = aClock(t);
  await tick({ scratch: true, env: { PILOT_SELF_RIGHT: '1', PILOT_SELF_RIGHT_BRANCH: FEAT } });
  assert.equal(started.length, 2);
  const { host, git } = aRepo(t, { reviews: [{ head: FEAT, headSha: SHA, crossRepo: false }, { head: 'feat/other', headSha: SHA, crossRepo: false }] });
  host.checks = () => RED;
  assert.deepEqual(redBranches({ host, git, items: [], rights: [], only: FEAT }).map(({ branch }) => branch), [FEAT]);
});

test('old logs go', (t) => {
  const { repo, pass } = aRepo(t);
  const DAY = 24 * HOUR;
  const at = new Date(NOW).toISOString();
  const [posted, unposted, going] = ['feat/a', 'feat/b', 'feat/c'].map((branch) => openRight(repo, { kind: 'problem', branch, base: SHA, text: 'red' }, { addWorktree() {} }).id);
  for (const id of [posted, unposted]) noteRight(id, { type: 'ended', line: 'Self-right stopped', at });
  noteRight(posted, { type: 'posted', item: 'itm_1', at });
  pass();
  const reruns = path.join(process.env.PILOT_DECK_DIR, 'rights', 'reruns');
  fs.utimesSync(path.join(reruns, '71.json'), NOW / 1000, NOW / 1000);
  const left = () => [rightsOf(repo).map(({ id }) => id).sort(), fs.readdirSync(reruns)];

  dropOldRights(NOW + 29 * DAY);
  assert.deepEqual(left(), [[posted, unposted, going].sort(), ['71.json']]);
  dropOldRights(NOW + 31 * DAY);
  assert.deepEqual(left(), [[unposted, going].sort(), []]);
});

test('a store with no right yet has nothing to drop', (t) => {
  tempDeck(t);
  assert.doesNotThrow(() => dropOldRights(NOW));
});
