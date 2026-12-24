/**
 * self-right S2 (spec 8, 10, 12): what the deck's tick does with a fix that was handed on or ended: the second reader,
 * one closing line, one case that wakes the pilot, and nothing started while the deck is paused.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { setPause } from '../deck-pause.mjs';
import { isOpen } from '../items.mjs';
import { eventsOf, noteRight, openRight, rightsOf } from '../rights.mjs';
import { tickRights } from '../self-righter.mjs';
import { listItems, repliesSince } from '../store.mjs';
import { tempDeck } from '../testUtils.mjs';

const CLAUDE = path.resolve(os.tmpdir(), 'no-such-claude', process.platform === 'win32' ? 'claude.exe' : 'claude');
const [BASE, HEAD] = ['a', 'b'].map((digit) => digit.repeat(40));

/** A right on a repository with no git behind it, and a tick whose agents are stubs. */
function aRight(t, { kind = 'problem', branch = 'ann-pilot', text = 'the total is off by one', events = [] } = {}) {
  tempDeck(t);
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-right-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }));
  const repo = path.join(root, 'repo');
  const { id } = openRight(repo, { kind, branch, base: BASE, text }, { addWorktree: ({ worktree }) => fs.mkdirSync(worktree, { recursive: true }) });
  for (const event of events) noteRight(id, event);
  const spawned = [];
  const killed = [];
  const live = new Set();
  const spawn = (command, args, options) => {
    const child = new EventEmitter();
    child.pid = 40_000 + spawned.length;
    live.add(child.pid);
    const call = { args, options, brief: '', exit: () => { live.delete(child.pid); child.emit('exit', 0, null); } };
    child.stdin = { on() {}, end(brief) { call.brief = brief; } };
    child.kill = () => killed.push(child.pid);
    spawned.push(call);
    return child;
  };
  const logged = [];
  const announced = [];
  const announce = () => announced.push(repliesSince(0).replies.length);
  const alive = (pid) => live.has(pid);
  const tick = (env = {}) => tickRights({ spawn, env: { PATH: '', ...env }, claude: CLAUDE, home: root, log: (line) => logged.push(line), announce, alive });
  return { id, repo, spawned, killed, logged, announced, tick };
}

const saved = { type: 'saved', head: HEAD };
const done = { type: 'done', head: HEAD };
const fresh = { type: 'fresh', head: HEAD };

test('a fix that is done gets one reader, told what broke and nothing the fixer said', async (t) => {
  const { id, repo, spawned, tick } = aRight(t, { events: [{ type: 'started', role: 'fix', round: 1, pid: 1 }, saved, done, fresh] });
  await tick();
  await tick();
  assert.equal(spawned.length, 1);
  const [{ args, brief }] = spawned;
  assert.equal(args[args.indexOf('--agent') + 1], 'pilot:pilot-self-right-reader');
  assert.deepEqual(args[args.indexOf('--tools') + 1].split(',').filter((tool) => ['Edit', 'Write', 'NotebookEdit'].includes(tool)), []);
  assert.deepEqual(args.filter((word) => /^(Bash|Edit|Write)/.test(word)), ['Bash(pilot self-right review *)']);
  assert.match(brief, /the total is off by one/);
  assert.match(brief, new RegExp(HEAD));
  assert.equal(rightsOf(repo)[0].state, 'reading', 'its start is no move of its own');
  assert.equal(eventsOf(id).at(-1).role, 'read');
});

test('a reader that ends with no verdict gets a successor, and three end the right as a case', async (t) => {
  const { repo, spawned, tick } = aRight(t, { events: [saved, done, fresh] });
  for (let start = 1; start <= 3; start += 1) {
    await tick();
    assert.equal(spawned.length, start);
    const { args, exit } = spawned.at(-1);
    assert.equal(args[args.indexOf('--agent') + 1], 'pilot:pilot-self-right-reader');
    assert.equal(rightsOf(repo)[0].state, 'reading');
    exit();
  }
  await tick();
  await tick();
  assert.equal(spawned.length, 3, 'no 4th reader');
  assert.equal(rightsOf(repo)[0].state, 'ended', 'and the fix does not land unread');
  const [report, ...more] = listItems();
  assert.deepEqual(more, []);
  assert.match(report.title, /^Case: .*no verdict/);
  assert.ok(isOpen(report));
});

for (const [name, end, reason] of [
  ['over the bar', { type: 'over', why: 'over the bar: 101 of 100 lines' }, 'over the bar: 101 of 100 lines'],
  ['refused', { type: 'refused', why: 'Is this a fix? It only deletes the assertion; tell me why.' }, 'It only deletes the assertion'],
  ['stopped with a case', { type: 'stopped', why: '3 agents saved nothing', case: 'three starts, no commit' }, 'three starts, no commit'],
  ['stopped, the case its reason', { type: 'stopped', why: 'ended 3 times', case: 'ended 3 times' }, 'ended 3 times'],
]) {
  test(`a case is posted once and wakes the pilot: ${name}`, async (t) => {
    const { repo, spawned, announced, tick } = aRight(t, { text: 'Why is the total off?', events: [saved, end] });
    await tick();
    await tick();
    const reports = listItems().filter((item) => item.kind === 'report');
    assert.equal(reports.length, 1);
    const [report] = reports;
    assert.match(report.title, /^Case: /);
    assert.ok(isOpen(report));
    assert.equal(report.repo, repo);
    for (const said of ['Why is the total off?', HEAD.slice(0, 7)]) assert.ok(report.body.includes(said), said);
    assert.ok(!report.body.includes('repo-right-'), 'and no worktree, which goes');
    assert.equal(`${report.title}\n${report.body}`.split(reason).length - 1, 1, 'the reason is said, and once');
    assert.deepEqual(repliesSince(0).replies.map(({ itemId, from, event }) => [itemId, from, event]), [[report.id, 'deck', 'self-right-case']]);
    assert.deepEqual(announced, [1], 'parked waits and open pages are told once, with the line already stored');
    assert.equal(spawned.length, 0);
  });
}

test('an ended right leaves one line', async (t) => {
  const line = 'Self-right: gate was flaky on ann-pilot, green on a re-run';
  const { id, tick } = aRight(t, { events: [{ type: 'ended', line }] });
  await tick();
  await tick();
  const items = listItems();
  assert.deepEqual(items.map(({ kind, title }) => [kind, title]), [['report', line]], 'one report, no question');
  assert.equal(isOpen(items[0]), false);
  assert.deepEqual(repliesSince(0).replies, [], 'and wakes nobody');
  assert.equal(eventsOf(id).filter((event) => event.type === 'ended').length, 1);
});

test('a long line is cut with an ellipsis, and no cut leaves half an emoji', async (t) => {
  const change = `a${'\u{1F600}'.repeat(60)}`;
  const { tick } = aRight(t, { text: `xy ${'abc '.repeat(20)}\n${'\u{1F600}'.repeat(6000)}x`, events: [saved, { type: 'landed', sha: HEAD, change }] });
  await tick();
  const [{ title, body }] = listItems();
  assert.match(title, /^Self-right fixed xy (abc )+abc… on ann-pilot: a\u{1F600}+… \(bbbbbbb\)$/u);
  assert.ok(title.isWellFormed() && body.isWellFormed());
});

test('a stopped line past its length ends in an ellipsis', async (t) => {
  const { tick } = aRight(t, { kind: 'check', events: [{ type: 'stopped', why: 'the total '.repeat(40) }] });
  await tick();
  const [{ title }] = listItems();
  assert.ok(title.length <= 200 && title.endsWith('…'), title);
});

test('a red check whose right stopped leaves one line that says why', async (t) => {
  const { id, tick } = aRight(t, { kind: 'check', events: [{ type: 'stopped', why: 'it does not reproduce' }] });
  await tick();
  await tick();
  const [report, ...more] = listItems();
  assert.deepEqual(more, []);
  assert.equal(report.title, 'Self-right stopped on ann-pilot: it does not reproduce');
  assert.equal(isOpen(report), false);
  assert.equal(eventsOf(id).find((event) => event.type === 'ended').line, report.title);
});

test('a line the deck will not store still leaves one, which says where to read it', async (t) => {
  const { id, tick, logged } = aRight(t, { kind: 'check', events: [{ type: 'stopped', why: 'which total do you want?' }] });
  await tick();
  await tick();
  const [report, ...more] = listItems();
  assert.deepEqual(more, []);
  assert.match(report.title, /^Self-right ended on ann-pilot/);
  assert.ok(report.body.includes(id));
  assert.equal(logged.length, 1, 'the refusal is in the log, once');
});

test('a post cut short before it was recorded is finished, not repeated', async (t) => {
  const { id, tick } = aRight(t, { events: [saved, { type: 'over', why: 'over the bar: 6 of 5 files' }] });
  await tick();
  const log = path.join(process.env.PILOT_DECK_DIR, 'rights', id, 'events.jsonl');
  fs.writeFileSync(log, fs.readFileSync(log, 'utf8').split('\n').filter((line) => !line.includes('"posted"')).join('\n'));
  await tick();
  assert.equal(listItems().length, 1);
  assert.equal(repliesSince(0).replies.length, 1);
});

test('a fix its reader passed is landed by one child at a time, and none while the deck is paused', async (t) => {
  const { id, repo, spawned, logged, tick } = aRight(t, { events: [saved, done, { type: 'passed', head: HEAD }] });
  fs.mkdirSync(repo);
  setPause(true, 'user');
  await tick();
  assert.equal(spawned.length, 0);
  setPause(false, 'user');
  await tick({ PILOT_DECK_NO_LAND: '1' });
  assert.equal(spawned.length, 0);
  await tick();
  await tick();
  assert.equal(spawned.length, 1, 'one pass at a time');
  const [{ args, options, exit }] = spawned;
  assert.deepEqual([path.basename(args[0]), ...args.slice(1)], ['self-right-land.mjs', id]);
  assert.ok(path.isAbsolute(args[0]) && !args[0].startsWith(repo), "the deck's own copy, never the repository's");
  assert.equal(options.cwd, repo);
  exit();
  await tick();
  assert.equal(spawned.length, 2, 'still waiting on CI: the next tick asks again');
  assert.deepEqual(logged, []);
});

test('a landed fix leaves one line: what broke, what changed and the commit', async (t) => {
  const { tick } = aRight(t, { text: `Why is it off? ${'w'.repeat(400)}\nIt was 3.`, events: [saved, done, { type: 'landed', sha: 'c'.repeat(40), change: 'does it count from zero?' }] });
  await tick();
  await tick();
  const [report, ...more] = listItems();
  assert.deepEqual(more, []);
  assert.match(report.title, /^Self-right fixed Why is it off\? w+… on ann-pilot: does it count from zero\? \(ccccccc\)$/);
  assert.ok(report.title.length <= 200, report.title);
  assert.equal(isOpen(report), false);
});

test('a reported problem its agent stopped on is a case: no scan would find it again', async (t) => {
  const { tick, announced } = aRight(t, { events: [{ type: 'stopped', why: 'it does not reproduce' }] });
  await tick();
  const [report, ...more] = listItems();
  assert.deepEqual(more, []);
  assert.equal(report.title, 'Case: Self-right stopped on ann-pilot: it does not reproduce');
  assert.ok(isOpen(report));
  assert.deepEqual(announced, [1], 'and the pilot is woken');
});

test('a reported problem whose branch moved is a case, and a red check is not: the next scan reads that again', async (t) => {
  const moved = [saved, done, { type: 'passed', head: HEAD }, { type: 'moved', to: 'd'.repeat(40) }];
  for (const [kind, title] of [
    ['problem', 'Case: Self-right stopped: ann-pilot moved to ddddddd'],
    ['check', 'Self-right stopped: ann-pilot moved to ddddddd'],
  ]) {
    const { tick } = aRight(t, { kind, events: moved });
    await tick();
    const [report, ...more] = listItems();
    assert.deepEqual([report.title, isOpen(report), more], [title, kind === 'problem', []]);
  }
});

test('a case on a feature branch says its fix was pushed there, one on the pilot branch does not', async (t) => {
  for (const [branch, there] of [['feat/shop', true], ['ann-pilot', false]]) {
    const { tick } = aRight(t, { branch, events: [saved, done, { type: 'passed', head: HEAD }, { type: 'spent', check: 'gate' }] });
    await tick();
    const [{ body }] = listItems();
    assert.equal(body.includes(`pushed to \`${branch}\``), there, body);
  }
});

test('a paused deck starts nothing', async (t) => {
  const { spawned, killed, tick } = aRight(t);
  setPause(true, 'user');
  await tick();
  assert.equal(spawned.length, 0);
  setPause(false, 'user');
  await tick();
  assert.equal(spawned.length, 1);
  setPause(true, 'user');
  await tick();
  assert.deepEqual(killed, [], 'a running agent is left to finish');
});

test('one child clears an ended right, once its agent is gone and while the deck may push', async (t) => {
  const { id, repo, spawned, tick } = aRight(t);
  fs.mkdirSync(repo);
  await tick();
  assert.equal(spawned.length, 1, 'its agent');
  noteRight(id, { type: 'over', why: 'over the bar: 6 of 5 files' });
  await tick();
  assert.equal(spawned.length, 1, 'which is still in the worktree');
  assert.equal(listItems().length, 1, 'the report waits for nothing');
  spawned[0].exit();
  await tick({ PILOT_DECK_NO_LAND: '1' });
  setPause(true, 'user');
  await tick();
  assert.equal(spawned.length, 1);
  setPause(false, 'user');
  await tick();
  await tick();
  assert.equal(spawned.length, 2);
  assert.deepEqual([path.basename(spawned[1].args[0]), ...spawned[1].args.slice(1)], ['self-right-land.mjs', id]);
  noteRight(id, { type: 'cleared' });
  spawned[1].exit();
  await tick();
  assert.equal(spawned.length, 2);
});

test('a fix that is done gets a fresh tree from a child before its reader', async (t) => {
  const { id, repo, spawned, tick } = aRight(t, { events: [saved, done] });
  fs.mkdirSync(repo);
  await tick({ PILOT_DECK_NO_LAND: '1' });
  assert.deepEqual(spawned.map(({ args }) => path.basename(args[0])), ['self-right-land.mjs'], 'it pushes nothing');
  noteRight(id, fresh);
  spawned[0].exit();
  await tick();
  assert.ok(spawned[1].args.includes('pilot:pilot-self-right-reader'));
});
