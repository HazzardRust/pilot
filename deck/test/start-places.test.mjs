/**
 * usage-limit-wait S2 (spec 10, 11, 12): each place the deck starts a program goes through the real helper thread here,
 * with a program that is not there, and says what it said when main did the starting. The backup and the git calls go
 * through `runProgram`, whose two limits are at the foot. Nothing here starts a session, a browser or a landing.
 */

import '../../scripts/test/lib/fake-home.mjs';
import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';

import { holdAwake } from '../awake.mjs';
import { startBackups } from '../backups.mjs';
import { KIND_GATE2, SIGN_OFF } from '../items.mjs';
import { adoptLandings, startLanding } from '../landing.mjs';
import { openDeck } from '../open.mjs';
import { startPrWrite } from '../pr-writes.mjs';
import { planDrift } from '../recut.mjs';
import { runProgram } from '../run-program.mjs';
import { startRunPrune } from '../run-prune.mjs';
import { startSession } from '../session.mjs';
import { startProgram } from '../starter.mjs';
import { DeckRefusal, LANDING_INTERRUPTED, addReply, listItems, postItem, registerRun, setSlices } from '../store.mjs';
import { repoOf } from '../telemetry.mjs';
import { tempDeck, withTicket } from '../testUtils.mjs';
import { tickScan } from '../../scripts/self-right-scan.mjs';

const itemOf = (id) => listItems().find((item) => item.id === id);
const { PILOT_DECK_NO_LAND: _off, ...landing } = process.env;

function scratch(t, name) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), `pilot-places-${name}-`)));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  return dir;
}

async function until(what, look) {
  for (const end = Date.now() + 20_000; ; await new Promise((resolve) => setTimeout(resolve, 20))) {
    const seen = look();
    if (seen) return seen;
    assert.ok(Date.now() < end, what);
  }
}

/** Runs the test with each of `values` set on `target`, put back at its end. */
function swap(t, target, values) {
  for (const [key, value] of Object.entries(values)) {
    const had = Object.hasOwn(target, key);
    const before = target[key];
    if (value === undefined) delete target[key];
    else target[key] = value;
    t.after(() => (had ? (target[key] = before) : delete target[key]));
  }
}

/** Node itself is `missing` for the test, so a place that starts `process.execPath` finds no program. */
function withoutNode(t) {
  const missing = path.join(scratch(t, 'bin'), 'missing.exe');
  swap(t, process, { execPath: missing });
  return `spawn ${missing} ENOENT`;
}

/** What the deck wrote to its log during the test. */
function theLog(t) {
  const lines = [];
  t.mock.method(console, 'error', (...said) => lines.push(said.join(' ')));
  return lines;
}

/** A signed gate2 whose ticket's run names a worktree of its repository. */
function aSignedGate2(t) {
  const repo = scratch(t, 'repo');
  fs.mkdirSync(path.join(repo, '.git'));
  const worktree = scratch(t, 'wt');
  fs.writeFileSync(path.join(worktree, '.git'), `gitdir: ${repo.replaceAll('\\', '/')}/.git/worktrees/feat-x\n`);
  const evidence = withTicket({ pr: '#16', sha: '0305827' }, repo, 'yellow');
  setSlices(registerRun({ repo, pid: process.pid }).id, [], undefined, { slug: 'x', ticket: evidence.ticket, worktree });
  const gate = postItem({ kind: KIND_GATE2, title: 'Gate 2', body: 'Walk it.', repo, author: 'qa', ...evidence });
  addReply(gate.id, SIGN_OFF);
  return gate.id;
}

test('a landing that cannot start says why on its thread', async (t) => {
  tempDeck(t);
  const gate = aSignedGate2(t);
  const why = withoutNode(t);

  startLanding(gate, { env: landing });

  await until('the landing is refused', () => itemOf(gate).landing.state === 'refused');
  assert.equal(itemOf(gate).landing.line, `NOT landed: pilot land could not start (${why})`);
});

test('a landing whose exit code was lost with the helper thread is judged by its own line', (t) => {
  tempDeck(t);
  for (const [said, state] of [['landed feat/x on pilot at abcdef1\n', 'landed'], ['tests run\n', 'refused']]) {
    const gate = aSignedGate2(t);
    const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough() });
    startLanding(gate, { env: landing, spawn: () => child });
    child.stdout.emit('data', said);
    child.emit('close', null, null);
    assert.equal(itemOf(gate).landing.state, state, said);
  }
});

test('a pull request update and a run clean-up that cannot start say why on the ticket', async (t) => {
  const repo = scratch(t, 'repo');
  const why = withoutNode(t);
  const notes = [];
  const note = (ticket, _event, text) => notes.push(`${ticket} ${text}`);

  startPrWrite('itm_0123456789ab', repo, { env: landing, note });
  startRunPrune('itm_ba9876543210', repo, 'x', 'planned', { env: landing, note });

  await until('both are noted', () => notes.length === 2);
  assert.deepEqual(notes.toSorted(), [
    `itm_0123456789ab feature PR not updated: pilot pr could not start (${why})`,
    `itm_ba9876543210 worktrees after planned: pilot worktrees could not start (${why})`,
  ]);
});

test('a scan and a backup that cannot start say why in the log', async (t) => {
  tempDeck(t);
  const repo = scratch(t, 'repo');
  registerRun({ repo, pid: process.pid });
  const why = withoutNode(t);
  const lines = theLog(t);

  tickScan({ env: {} });
  t.after(startBackups());

  await until('both are said', () => lines.length === 2);
  assert.deepEqual(lines.toSorted(), [`[deck] the backup was not written: ${why}`, `[deck] the self-right scan of ${repo} failed: ${why}`]);
});

test('a keep-awake holder and a browser that cannot start say why in the log', async (t) => {
  const missing = path.join(scratch(t, 'bin'), 'missing.exe');
  const lines = theLog(t);
  swap(t, process.env, { PILOT_DECK_NO_OPEN: undefined, PILOT_DECK_DIR: undefined, PILOT_DECK_PORT: undefined });
  // Both start a program of the system's, which is there: only its name is changed on the way.
  const start = (_command, args, options) => startProgram(missing, args, options);

  const awake = holdAwake({ facts: () => ({ lastHeardAt: Date.now(), landings: 0, armedDefaults: 0 }), spawn: start, platform: 'win32', pid: process.pid, intervalMs: 10 });
  t.after(() => awake.stop());
  assert.equal(openDeck(start, 'win32', null), true);

  await until('both are said', () => lines.length >= 2);
  const [browser, holder] = lines.toSorted();
  assert.match(browser, /^\[deck\] could not open .*deck-open\.html: /);
  assert.ok(browser.endsWith(`spawn ${missing} ENOENT`), browser);
  assert.equal(holder, `[deck] the keep-awake holder failed (spawn ${missing} ENOENT); the machine may sleep, trying again next minute`);
});

test('with no git, telemetry counts the folder itself and a plan is unchecked', async (t) => {
  tempDeck(t);
  const repo = scratch(t, 'repo');
  swap(t, process.env, { PATH: scratch(t, 'empty') });

  assert.equal(await repoOf(repo), repo);
  assert.deepEqual(await planDrift(repo, { sha: 'a'.repeat(40), branch: 'design/x', artefact: 'docs/design/x/architecture.md' }), { state: 'unchecked', reason: 'git config: spawn git ENOENT' });
});

test('Start pressed twice asks for one window, and one that did not open can be pressed again', async (t) => {
  const repo = scratch(t, 'repo');
  const lines = theLog(t);
  let asked = 0;
  const press = () => startSession(repo, {
    platform: 'win32',
    env: { SystemRoot: path.join(repo, 'no-windows') },
    claude: 'C:/Program Files/Claude/claude.exe',
    home: scratch(t, 'home'),
    reach: { level: 'nothing', chosen: true },
    spawn: (...args) => {
      asked += 1;
      return startProgram(...args);
    },
  });

  press();
  assert.throws(press, (err) => err instanceof DeckRefusal && err.message === 'a session is already starting in this deck');
  assert.equal(asked, 1);

  await until('the failure is said', () => lines.length === 1);
  assert.match(lines[0], /^\[deck\] could not start a session in .*: spawn .*cmd\.exe ENOENT$/);
  press();
  assert.equal(asked, 2);
  await until('the second failure is said', () => lines.length === 2);
});

test('a landing whose deck died before its pid was stored reads interrupted', async (t) => {
  tempDeck(t);
  const gate = aSignedGate2(t);
  const unanswered = Object.assign(new EventEmitter(), { stdout: null, stderr: null });
  startLanding(gate, { env: landing, spawn: () => unanswered, clock: { setTimeout: () => undefined, clearTimeout: () => undefined } });
  assert.deepEqual([itemOf(gate).landing.state, itemOf(gate).landing.pid], ['running', undefined]);

  await adoptLandings({ table: () => assert.fail('no pid to look for') });

  assert.equal(itemOf(gate).landing.state, 'refused');
  assert.equal(itemOf(gate).replies.at(-1).text, LANDING_INTERRUPTED);
});

test('a program that runs too long or prints too much is stopped, and says which', async () => {
  const run = (code, limits) => new Promise((resolve) => {
    const program = runProgram(process.execPath, ['-e', code], { windowsHide: true, ...limits }, (error, stdout) => resolve({ program, error, stdout }));
  });

  const slow = await run('setInterval(() => {}, 1000)', { timeout: 500 });
  assert.equal(slow.error.killed, true);
  assert.match(slow.error.message, /^Command failed: /);

  const loud = await run("setInterval(() => process.stdout.write('x'.repeat(1000)), 10)", { maxBuffer: 5000 });
  assert.equal(loud.error.message, 'stdout maxBuffer length exceeded');
  await until('it is gone', () => loud.program.over);
});
