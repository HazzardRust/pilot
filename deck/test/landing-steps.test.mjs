/**
 * S6 of landing-fixes: the thread says which test run a landing is on (spec 13; L10, A15). No process is started: the
 * landing's child is a stand-in, or this process under a row that names it a land.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { raiseLine } from '../../scripts/raise-caps.mjs';
import { landingStep } from '../../scripts/limited-run.mjs';
import { closingReportOf } from '../closing-report.mjs';
import { KIND_GATE2, SIGN_OFF, threadState } from '../items.mjs';
import { clockOf, holdLanding, landDir, postSteps } from '../land-child.mjs';
import { landerWait } from '../lander.mjs';
import { adoptLandings, startLanding } from '../landing.mjs';
import { addReply, beginLanding, interruptLandings, listItems, ownerFilter, postItem, registerRun, repliesSince, setSlices, settleLanding } from '../store.mjs';
import { tempDeck, withTicket } from '../testUtils.mjs';

const MAIN = 'test run starting: the merge of main into your pilot branch';
const FEATURE = 'test run starting: this feature on your pilot branch';
const WAITING = 'waiting for a turn to test: other test runs are using every place';
const TURN = 'its turn came: testing now';
const LANDED = 'landed feat/x on pilot at 1a2b3c4';

const itemOf = (id) => listItems().find((item) => item.id === id);
/** The deck's lines on the thread after `landing started in …`. */
const said = (id) => itemOf(id).replies.filter(({ author }) => author === 'deck').map(({ text }) => text).filter((text) => !text.startsWith('landing started'));
const step = (id, name) => landingStep(name, { PILOT_CLOCK: clockOf(id) });

/** A signed gate2 whose ticket's run record names a worktree of its repository. */
function aGate2(t) {
  tempDeck(t);
  const [repo, worktree] = ['repo', 'wt'].map((name) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), `pilot-steps-${name}-`));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    return dir;
  });
  fs.mkdirSync(path.join(repo, '.git'));
  fs.writeFileSync(path.join(worktree, '.git'), `gitdir: ${repo.replace(/\\/g, '/')}/.git/worktrees/feat-x\n`);
  const evidence = withTicket({ pr: '#16', sha: '0305827' }, repo, 'yellow');
  setSlices(registerRun({ repo, pid: process.pid }).id, [], undefined, { slug: 'x', ticket: evidence.ticket, worktree });
  const { id } = postItem({ kind: KIND_GATE2, title: 'Gate 2', body: 'Walk it.', repo, author: 'qa', ...evidence });
  addReply(id, SIGN_OFF);
  return { id, repo, worktree };
}

/** A landing of `gate` that is running, with a land dir, and no deck following it. */
function running({ id, worktree }) {
  beginLanding(id, { worktree });
  fs.mkdirSync(landDir(id), { recursive: true });
}

/** A deck's timers, fired by the test: `tick()` is one round of its intervals. */
function aClock() {
  const every = [];
  const clock = { setTimeout: () => undefined, clearTimeout: () => undefined, setInterval: (fn, ms) => every.push({ fn, ms }), clearInterval: () => undefined };
  return { clock, every, tick: () => every.forEach(({ fn }) => fn()) };
}

/** `startLanding` on a stand-in child, whose land ends with `end()`. */
function aLanding({ id }) {
  const child = Object.assign(new EventEmitter(), { stdout: null, stderr: null });
  const timers = aClock();
  let repaints = 0;
  startLanding(id, { spawn: () => child, env: {}, clock: timers.clock, announce: () => (repaints += 1) });
  const end = () => (fs.writeFileSync(path.join(landDir(id), 'out'), `${LANDED}\n`), child.emit('close', 0));
  return { ...timers, end, repaints: () => repaints };
}

test('each test run says so when it starts', (t) => {
  const gate = aGate2(t);
  const { every, tick, end, repaints } = aLanding(gate);
  assert.ok(every.length === 1 && every[0].ms <= 4000, 'looked for within 5 seconds, a second of it the runner\'s');

  step(gate.id, 'testing main');
  tick();
  assert.deepEqual([said(gate.id), repaints()], [[MAIN], 1]);
  tick();
  step(gate.id, 'testing feature');
  tick();
  assert.deepEqual([said(gate.id), repaints()], [[MAIN, FEATURE], 2], 'an open page is repainted only for a line');

  step(gate.id, 'waiting');
  end();
  assert.deepEqual(said(gate.id), [MAIN, FEATURE, WAITING, LANDED], 'one written just before the end is above the end');
});

test('the lines wake nobody', async (t) => {
  const gate = aGate2(t);
  running(gate);
  const seen = async () => ({
    pilot: repliesSince(0).replies.filter(ownerFilter('pilot')),
    qa: repliesSince(0).replies.filter(ownerFilter('qa')),
    lander: await landerWait({ repo: gate.repo, since: 0, timeoutMs: 10, subscribe: () => () => {} }),
    state: threadState(itemOf(gate.id)),
  });
  for (const text of [undefined, 'What is it waiting for?']) {
    if (text) addReply(gate.id, text);
    const before = await seen();
    const count = said(gate.id).length;
    step(gate.id, 'waiting');
    step(gate.id, 'turn');
    postSteps(gate.id);
    assert.deepEqual(await seen(), before);
    assert.deepEqual(said(gate.id).slice(count), [WAITING, TURN]);
  }
  assert.ok(itemOf(gate.id).replies.every(({ author, seq }) => author !== 'deck' || seq === undefined));
});

test('a restarted deck posts the rest, once', (t) => {
  const gate = aGate2(t);
  running(gate);
  holdLanding(gate.id, process.pid);
  step(gate.id, 'testing main');
  postSteps(gate.id);
  assert.deepEqual(said(gate.id), [MAIN]);

  const { clock, tick } = aClock();
  const land = { pid: process.pid, ppid: 1, name: 'node', command: 'node /x/bin/pilot.mjs land', ageS: 0 };
  void adoptLandings({ clock, table: () => [land] });
  tick();
  assert.deepEqual(said(gate.id), [MAIN], 'not the first again');
  step(gate.id, 'testing feature');
  tick();
  tick();
  assert.deepEqual(said(gate.id), [MAIN, FEATURE]);
});

test('a landing begun again posts none of the lines an interrupted one left', (t) => {
  const gate = aGate2(t);
  running(gate);
  step(gate.id, 'testing main');
  postSteps(gate.id);
  assert.equal(itemOf(gate.id).landing.steps, 1);
  interruptLandings(() => false);
  const before = said(gate.id);

  const { tick } = aLanding(gate);
  tick();
  assert.deepEqual(said(gate.id), before);
  step(gate.id, 'testing feature');
  tick();
  assert.deepEqual(said(gate.id), [...before, FEATURE], 'its first line, counted from 0 again');
});

test('the closing report is unchanged', (t) => {
  const gate = aGate2(t);
  running(gate);
  const raised = raiseLine({ name: 'SPAWN_CEILING', from: 15153, to: 15274, count: 15253 });
  settleLanding(gate.id, { ok: false, line: `${raised}\nNOT landed: npm test failed` });
  running(gate);
  const report = () => closingReportOf({ feature: 'x', slug: 'x', slices: [] }, { ...itemOf(gate.id), landing: { state: 'landed', sha: '1a2b3c4', line: LANDED } }, []);
  const before = report();
  assert.ok(before.body.includes(raised));

  for (const name of ['testing main', 'waiting', 'turn', 'testing feature']) step(gate.id, name);
  postSteps(gate.id);
  assert.deepEqual(said(gate.id).slice(-4), [MAIN, WAITING, TURN, FEATURE]);
  assert.deepEqual(report(), before);
});

test('only known words reach the thread', (t) => {
  const gate = aGate2(t);
  running(gate);
  fs.writeFileSync(clockOf(gate.id), `NOT landed: x\n\nTurn\nturn \nturn\r\nconstructor\n__proto__\n${MAIN}\ntur`);
  postSteps(gate.id);
  assert.deepEqual(said(gate.id), []);
  fs.appendFileSync(clockOf(gate.id), 'n\nwaiting\n');
  postSteps(gate.id);
  assert.deepEqual(said(gate.id), [TURN, WAITING], 'a line half written is read once it is whole');
});

test('a lost file costs the lines only', (t) => {
  const gate = aGate2(t);
  const { tick, end } = aLanding(gate);
  fs.rmSync(clockOf(gate.id));
  tick();
  fs.mkdirSync(clockOf(gate.id)); // one that cannot be read, nor written
  step(gate.id, 'testing main');
  tick();
  end();
  assert.deepEqual([said(gate.id), itemOf(gate.id).landing.state], [[LANDED], 'landed']);
});
