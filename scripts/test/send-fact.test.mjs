/**
 * run-facts S3 (spec 2; E3): a merge, a refused merge and a red check reach the run record by themselves, and a deck
 * that is not there costs the command nothing. Each test has a deck and a ledger home of its own.
 */

import '../../deck/test/no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { closingReportOf } from '../../deck/closing-report.mjs';
import { runState } from '../../deck/run-state.mjs';
import { recordsFor, registerRun, setSlices } from '../../deck/store.mjs';
import { deckOnAPort } from '../../deck/testUtils.mjs';
import { main as checks } from '../checks-cli.mjs';
import { integrationFact, sendFact } from '../send-fact.mjs';
import { recordRun, testRunsFor } from '../test-ledger.mjs';

const REPO = path.resolve('D:/work/send-fact');
const SHA = '5fef2ab0123456789abcdef0123456789abcdef0';
const LATER = `9${SHA.slice(1)}`;

/** A deck of its own holding one run of two parts, and `send`, which posts to it as a command outside the suite does. */
async function aRun(t) {
  const url = await deckOnAPort(t);
  const run = registerRun({ repo: REPO, pid: process.pid });
  setSlices(run.id, [
    { slice: 'S1 boil', state: 'pushed 1111111', branch: 'slice/kettle-s1' }, { slice: 'S2 pour', state: 'planned', after: ['S1'] },
  ], 'Kettle', { slug: 'kettle' });
  const send = (fact) => sendFact({ cwd: REPO, ...fact }, { url, env: {} });
  return { send, url, record: () => recordsFor(REPO)[0], part: (n) => recordsFor(REPO)[0].slices[n] };
}

/** This user's home, moved to a folder of the test's own, where the daemon and the commands find one ledger. */
function aHome(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-ledger-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  t.mock.method(os, 'homedir', () => home);
  return home;
}

test('a merge and a refused merge reach their part', async (t) => {
  aHome(t);
  const { send, record, part } = await aRun(t);

  await send({ kind: 'refused', branch: 'slice/kettle-s1', line: 'NOT integrated slice/kettle-s1: merge conflict in lid.mjs; nothing merged or pushed' });
  assert.equal(part(0).state, 'pushed, not integrated: slice/kettle-s1: merge conflict in lid.mjs; nothing merged or pushed');
  assert.ok(part(0).at);

  await send({ kind: 'refused', branch: 'slice/kettle-s1', line: `token ${'ghp_'}${'a1B2'.repeat(9)}` });
  assert.match(part(0).state, /^pushed, not integrated: its output was withheld/);

  await send({ kind: 'merged', branch: 'slice/kettle-s1', sha: SHA });
  assert.equal(part(0).state, 'integrated 5fef2ab');
  await send({ kind: 'refused', branch: 'slice/kettle-s1', line: 'NOT integrated slice/kettle-s1: already gone' });
  assert.equal(part(0).state, 'integrated 5fef2ab', 'a part never moves backwards');

  await send({ kind: 'merged', branch: 'fix/kettle-s1', sha: LATER });
  assert.equal(part(0).state, 'integrated 9fef2ab', "a part's fix round is its own work");
  await send({ kind: 'merged', branch: 'slice/other-s1', sha: SHA });
  assert.equal(part(1).state, 'planned', "another run's branch moves nothing here");
});

test('what an integrate answer is, as a fact', () => {
  const branch = 'slice/kettle-s1';
  assert.deepEqual(integrationFact(REPO, 'origin/slice/kettle-s1', { ok: true, line: 'x', sha: SHA }), { cwd: REPO, kind: 'merged', branch, sha: SHA });
  assert.deepEqual(integrationFact(REPO, branch, { ok: false, line: 'NOT integrated' }), { cwd: REPO, kind: 'refused', branch, line: 'NOT integrated' });
  assert.equal(integrationFact(REPO, undefined, { ok: true, line: 'base taken', sha: SHA }), null, 'taking the base is no part');
});

test('a merge whose push failed is not called integrated, nor unmerged', async (t) => {
  aHome(t);
  const { send, part } = await aRun(t);
  await send(integrationFact(REPO, 'slice/kettle-s1', { ok: false, line: 'integrated slice/kettle-s1 locally at 5fef2ab: 4 pass; push or record failed (rejected)', sha: SHA }));
  assert.match(part(0).state, /^pushed, merged but not finished: .*push or record failed/);
});

test('no deck, no harm', async (t) => {
  const said = t.mock.method(process.stderr, 'write', () => true);
  const started = performance.now();
  const fact = { cwd: REPO, kind: 'merged', branch: 'slice/kettle-s1', sha: SHA };
  await sendFact(fact, { url: 'http://127.0.0.1:1', env: {} });
  await sendFact(fact, { url: 'not a url', env: {} });
  assert.ok(performance.now() - started < 2500);
  assert.equal(said.mock.callCount(), 0);

  const post = t.mock.method(globalThis, 'fetch', async () => new Response('{}'));
  await sendFact(fact, { url: 'http://127.0.0.1:1', env: { PILOT_GATE_HOME_STORE: 'x' } });
  assert.equal(post.mock.callCount(), 0, "a test's command is not the crew's");
  await sendFact(null, { url: 'http://127.0.0.1:1', env: {} });
  assert.equal(post.mock.callCount(), 0);
});

test('a red run and a red CI answer show as the last red check', async (t) => {
  const home = aHome(t);
  const { send, record } = await aRun(t);
  const branch = 'slice/kettle-s1';
  const red = () => runState(record()).red;

  recordRun({ where: 'implementer', branch, sha: SHA, exit: 1, minutes: 1 }, { home });
  await send({ kind: 'tested', branch });
  assert.deepEqual([red().where, red().branch], ['implementer', branch]);
  recordRun({ where: 'implementer', branch, sha: LATER, exit: 0, minutes: 1 }, { home });
  await send({ kind: 'tested', branch });
  assert.equal(red(), undefined, 'a later green clears it');

  const outcome = { red: 'fail', green: 'pass' };
  const git = (args) => {
    if (args[0] === 'rev-parse') return SHA;
    if (args[0] === 'for-each-ref') return `refs/heads/main\nrefs/remotes/origin/${branch}`;
    throw new Error('git failed');
  };
  t.mock.method(process.stdout, 'write', () => true);
  const ask = (state, argv = []) => checks(argv, {
    cwd: REPO, home, git, host: { checks: () => [{ name: 'gate (ubuntu-latest)', outcome: outcome[state] }] }, tell: async (fact) => send(fact),
  });
  const ci = () => testRunsFor({ slug: 'kettle', home }).filter((row) => row.where === 'ci').map((row) => row.exit);

  assert.equal(await ask('green'), 0);
  assert.deepEqual(ci(), [], 'a green CI with no red before it is no news');
  assert.equal(await ask('red'), 1);
  assert.equal(await ask('red'), 1);
  assert.deepEqual(ci(), [1], 'one red commit is one row, however often it is asked');
  assert.deepEqual([red().where, red().branch], ['ci', branch]);
  assert.equal(await ask('green', ['--leg', 'ubuntu-latest']), 0);
  assert.deepEqual(ci(), [1], 'one leg is not the whole CI');
  assert.equal(await ask('green'), 0);
  assert.deepEqual(ci(), [1, 0]);
  assert.equal(red(), undefined);
});

test('the closing report counts local runs, and CI answers apart', () => {
  const report = closingReportOf({ slug: 'kettle', tests: [{ where: 'qa', minutes: 2 }, { where: 'ci' }] }, {}, []);
  assert.match(JSON.stringify(report), /test runs: 1 local, 2 min \(qa 1\)/);
});
