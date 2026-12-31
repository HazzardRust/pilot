/**
 * The rule that stops a stopped ticket's dev servers (stop-dev-servers spec 1-4, 6, 8-10). No process is read or ended
 * here: the lists and the stop are given. The store, git and the worktrees are real, each test's own.
 */

import './no-open.mjs';
import { gitFixture } from '../../scripts/test/lib/git-fixture.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { SIGN_OFF } from '../items.mjs';
import { agentFact } from '../run-times.mjs';
import { gitView } from '../../scripts/git-view.mjs';
import { git } from '../../scripts/pilot-branch.mjs';
import { pathKey } from '../../hooks/lib/platform.js';
import { readDeck, writeDeck } from '../store-core.mjs';
import { deckSnapshot } from '../store-snapshot.mjs';
import { concludeOn } from '../store-stage.mjs';
import { addReply, listItems, parkTicket, registerRun, resolveItem, setSlices, takeTicket } from '../store.mjs';
import { postStored, shapedTicketBody, storedDeck, tempDeck } from '../testUtils.mjs';
import { STOPPED_WAIT_MS, dueTickets, stopServers, tickServers } from '../ticket-servers.mjs';

const MINUTE = 60_000;
const NOW = Date.parse('2027-01-01T12:00:00.000Z');
const ago = (minutes) => new Date(NOW - minutes * MINUTE).toISOString();
const never = () => false;

/** A repository with run x's worktree, run y's nested in it, and a folder a landing took off git's list. */
const aRepo = (t) => gitFixture(t, 'ticket-servers', (root) => {
  const repo = path.join(root, 'work');
  const run = (...args) => execFileSync('git', args, { cwd: repo, stdio: 'pipe' });
  fs.mkdirSync(repo);
  run('init', '-q', '-b', 'main');
  run('commit', '-q', '--allow-empty', '-m', 'base');
  const [mine, inner, off] = [path.join(root, 'work x'), path.join(root, 'work x', 'inner'), path.join(root, 'work-off')];
  run('worktree', 'add', '-q', '-b', 'feat/x', mine);
  run('worktree', 'add', '-q', '-b', 'feat/y', inner);
  for (const dir of [path.join(mine, 'web'), off]) fs.mkdirSync(dir);
  return { repo, mine, inner, off };
});

/** A ticket of `repo` with a run record under `slug`, and `agents` as the hooks write them: `[id, end?]`. */
function aTicket(repo, slug, fields, { agents = [['a1', ago(60)]], ...record } = {}) {
  const { id } = postStored({ kind: 'ticket', title: slug, body: shapedTicketBody(), repo, state: 'green', ...fields });
  setSlices(registerRun({ repo, pid: process.pid }).id, [{ slice: 'S1', state: 'building' }], undefined, { slug, ticket: id, ...record });
  const deck = readDeck();
  const entry = deck.records.find((each) => each.record.slug === slug);
  for (const [agent, end] of agents) {
    entry.record = agentFact(entry.record, { id: agent, agent: 'implementer', start: ago(120) });
    if (end) entry.record = agentFact(entry.record, { id: agent, end });
  }
  writeDeck(deck);
  return id;
}

const store = (id, change) => {
  const deck = readDeck();
  change(deck.items.find((item) => item.id === id), deck);
  writeDeck(deck);
};
const stored = (id) => listItems().find((item) => item.id === id);

/** Which tickets are due once every wait has passed with nobody at work. */
const dueAfterAll = (heardSince = never) => {
  const quietSince = new Map();
  dueTickets(deckSnapshot(), { now: NOW, quietSince, heardSince });
  return dueTickets(deckSnapshot(), { now: NOW + STOPPED_WAIT_MS.paused, quietSince, heardSince }).map((job) => job.ticket);
};

test('only four states count', (t) => {
  tempDeck(t);
  const { repo } = aRepo(t);
  const signed = [{ from: 'user', text: SIGN_OFF, repliedAt: ago(9) }];
  const gate2 = (ticket, landing) => postStored({ kind: 'gate2', title: 'Gate 2', body: 'Walk it.', repo, ticket, options: [SIGN_OFF], replies: signed, landing });

  const landed = aTicket(repo, 'landed', {});
  gate2(landed, { state: 'landed', at: ago(5) });
  const closed = aTicket(repo, 'closed', { resolvedAt: ago(5), resolution: 'done' });
  const parked = aTicket(repo, 'parked', { parkedAt: ago(5) });
  const paused = aTicket(repo, 'paused', { paused: { question: 'itm_000000000001', at: ago(5) } });
  assert.deepEqual(dueAfterAll(), [landed, closed, parked, paused]);

  aTicket(repo, 'released', { state: 'yellow' }, { agents: [['a2']] });
  aTicket(repo, 'queued', {});
  aTicket(repo, 'yielding', { state: 'yellow', yielding: { question: 'itm_000000000002', at: ago(5) } });
  aTicket(repo, 'taken', { live: true });
  for (const state of ['queued', 'running']) gate2(aTicket(repo, `land-${state}`, { parkedAt: ago(50) }), { state, startedAt: ago(5) });
  const walked = aTicket(repo, 'walked', { resolvedAt: ago(5), resolution: 'done' });
  const walk = postStored({ kind: 'walkthrough', title: 'Walk', body: 'Open it.', repo, ticket: walked });
  assert.deepEqual(dueAfterAll(), [landed, closed, parked, paused], 'none of the others');

  store(walk.id, (item) => Object.assign(item, { resolvedAt: ago(1), resolution: 'closed' }));
  assert.deepEqual(dueAfterAll(), [landed, closed, parked, paused, walked], 'once its walkthrough closes');
});

test('a ticket parked before its Gate 1 was signed is not parked after', (t) => {
  tempDeck(t);
  const { repo } = aRepo(t);
  const id = aTicket(repo, 'x', { state: 'red', live: true });
  parkTicket(id);
  assert.deepEqual(dueAfterAll(), [id], 'parked while it is planned');
  const gate1 = postStored({ kind: 'gate1', title: 'Gate 1', body: 'The design.', repo, ticket: id, options: [SIGN_OFF], artefact: 'docs/design/x/architecture.md', sha: '0305827', locked: 1, slices: '| S1 |', sliceCount: 1, branch: 'feat/x', surface: false });
  addReply(gate1.id, SIGN_OFF);
  resolveItem(gate1.id, 'Signed off.');
  assert.equal(stored(id).state, 'yellow');
  store(id, (ticket, deck) => concludeOn(deck, ticket)); // as a gate2's post does
  assert.deepEqual([stored(id).state, stored(id).live], ['green', undefined]);
  assert.deepEqual(dueAfterAll(), []);
});

test('an agent at work keeps the server', (t) => {
  tempDeck(t);
  const { repo } = aRepo(t);
  const id = aTicket(repo, 'x', { live: true }, { agents: [['a1', ago(60)], ['a2']] });
  parkTicket(id);
  assert.equal(typeof storedDeck().items.find((item) => item.id === id).parkedAt, 'string', 'the park is on disk');

  const quietSince = new Map();
  const due = (minutes, heardSince = never) => dueTickets(deckSnapshot(), { now: NOW + minutes * MINUTE, quietSince, heardSince }).length;
  assert.deepEqual([due(0), due(60)], [0, 0], 'a row with no end');

  store(id, (_, deck) => (deck.records[0].record = agentFact(deck.records[0].record, { id: 'a2', end: ago(1) })));
  assert.deepEqual([due(61), due(70.9)], [0, 0], 'the wait has not passed');
  const asked = [];
  assert.equal(due(71, (agent, at) => asked.push([agent, at]) === 2), 0, 'an ended agent is heard again');
  assert.deepEqual(asked, [['a1', Date.parse(ago(60))], ['a2', Date.parse(ago(1))]]);
  assert.deepEqual([due(72), due(81.9), due(82)], [0, 0, 1], 'counted again from its last work');

  takeTicket(id);
  assert.equal(stored(id).parkedAt, undefined);
  assert.equal(due(200), 0, 'taken again');

  aTicket(repo, 'typed', { parkedAt: ago(5) }, { agents: [] });
  assert.deepEqual(dueAfterAll(), [], 'a record with no row a tool wrote cannot tell');
});

test('a walkthrough holds the servers, and its close waits only for what is left', (t) => {
  tempDeck(t);
  const { repo } = aRepo(t);
  const id = aTicket(repo, 'x', { parkedAt: ago(5) });
  const walk = postStored({ kind: 'walkthrough', title: 'Walk', body: 'Open it.', repo, ticket: id });
  const close = (minutes) => store(walk.id, (item) => Object.assign(item, { resolvedAt: ago(-minutes), resolution: 'closed' }));
  const reopen = () => store(walk.id, (item) => { delete item.resolvedAt; });
  const quietSince = new Map();
  const due = (minutes, heardSince = never) => dueTickets(deckSnapshot(), { now: NOW + minutes * MINUTE, quietSince, heardSince }).map((job) => job.stop);
  assert.deepEqual([due(0), due(60)], [[], []], 'while it is open');
  close(60);
  assert.deepEqual(due(61), [ago(-60)], 'quiet for longer than the wait before the close');
  store(id, (ticket) => (ticket.serversStopped = ago(-60)));
  assert.deepEqual(due(62), [], 'dealt with');

  reopen(); // QA starts its server again (E8)
  assert.deepEqual(due(63), []);
  assert.deepEqual(due(95, () => true), [], 'an agent at work while it is open');
  assert.deepEqual(due(96), []);
  close(100);
  assert.deepEqual([due(100), due(105.9)], [[], []], 'heard 5 minutes before the close');
  assert.deepEqual(due(106), [ago(-100)]);

  store(id, (ticket) => Object.assign(ticket, { resolvedAt: ago(-107), resolution: 'done', serversStopped: ago(-107) }));
  assert.deepEqual(due(108), []);
  close(110);
  assert.deepEqual(due(110), [ago(-110)], 'closed again after the ticket was');
});

test('a leftover another ticket\'s record names is not this ticket\'s', (t) => {
  tempDeck(t);
  const { repo, off } = aRepo(t);
  const old = aTicket(repo, 'none', { resolvedAt: ago(5) }, { worktree: off });
  const ends = () => {
    const system = aSystem([[20, 9, 'node', off, true, 3001]]);
    stopServers(dueTickets(deckSnapshot(), { now: NOW, quietSince: new Map(), heardSince: never }), system);
    return system.ended.length === 1;
  };
  assert.equal(ends(), true);
  aTicket(repo, 'w', { live: true }, { worktree: off });
  assert.equal(ends(), false, 'a newer one');
  store(old, (_, deck) => Object.assign(deck.records.find(({ record }) => record.slug === 'w').record, { updatedAt: '2019-01-01T00:00:00.000Z', ticket: old }));
  assert.equal(ends(), false, 'nor an older one, whatever ticket is written on it');
});

test('a record under another run\'s slug is not the ticket\'s', (t) => {
  tempDeck(t);
  const { repo } = aRepo(t);
  const due = () => dueTickets(deckSnapshot(), { now: NOW, quietSince: new Map(), heardSince: never }).map(({ ticket, slug }) => [ticket, slug]);
  const live = aTicket(repo, 'live', { state: 'yellow', live: true, plan: { slug: 'live' } });
  const signed = aTicket(repo, 'x', { resolvedAt: ago(5), plan: { slug: 'x' } });
  const unsigned = aTicket(repo, 'small', { resolvedAt: ago(5) });
  postStored({ kind: 'ticket', title: 'Elsewhere', body: shapedTicketBody(), repo: path.dirname(repo), state: 'yellow', plan: { slug: 'small' } });
  assert.deepEqual(due(), [[signed, 'x'], [unsigned, 'small']]);

  // Written past deck_status, which refuses it (spec 11): a record an older deck wrote may still say this.
  const says = (ticket) => store(live, (_, deck) => {
    const [entry] = deck.records.splice(deck.records.findIndex(({ record }) => record.slug === 'live'), 1);
    deck.records.push({ ...entry, record: { ...entry.record, ticket, updatedAt: new Date().toISOString() } });
  });
  says(signed);
  assert.deepEqual(due(), [[signed, 'x'], [unsigned, 'small']], 'its own signed plan names its run');
  says(unsigned);
  assert.deepEqual(due(), [[signed, 'x']], 'an open ticket\'s signed plan names that run');
  store(signed, (ticket) => (ticket.plan.slug = 'live'));
  says(signed);
  assert.deepEqual(due().filter(([, slug]) => slug === 'live'), [], 'though both plans do');
  store(live, (ticket) => Object.assign(ticket, { resolvedAt: ago(5), live: undefined }));
  const walk = postStored({ kind: 'walkthrough', title: 'Walk', body: 'Open it.', repo, ticket: live });
  assert.deepEqual(due().filter(([, slug]) => slug === 'live'), [], 'closed, with its walkthrough open');
  store(walk.id, (item) => Object.assign(item, { resolvedAt: ago(1), resolution: 'closed' }));
  assert.deepEqual(due().filter(([, slug]) => slug === 'live'), [[signed, 'live']], 'once both are closed');
});

/** Which of `dirs` has its server ended by one pass over the store. */
const endedIn = (dirs) => {
  const system = aSystem(dirs.map((dir, at) => [20 + at, 9, 'node', dir, true, 3001 + at]));
  stopServers(dueTickets(deckSnapshot(), { now: NOW, quietSince: new Map(), heardSince: never }), system);
  return system.ended.map((pid) => dirs[pid - 20]);
};

test('a run filed under a worktree of the repository is still another ticket\'s', (t) => {
  tempDeck(t);
  const { repo, mine, inner } = aRepo(t);
  const live = aTicket(repo, 'x', { state: 'yellow', live: true });
  const strayed = aTicket(inner, 'x', { resolvedAt: ago(5) });
  assert.deepEqual(endedIn([mine]), [], 'by its record');
  store(live, (ticket, deck) => {
    ticket.plan = { slug: 'x' };
    deck.records = deck.records.filter(({ record }) => record.ticket === strayed);
  });
  assert.deepEqual(endedIn([mine]), [], 'by its signed plan');
  store(live, (ticket) => (ticket.repo = path.join(path.dirname(repo), 'gone')));
  assert.deepEqual(endedIn([mine]), [], 'from a folder that is gone');
  store(live, (ticket) => Object.assign(ticket, { resolvedAt: ago(5), live: undefined }));
  postStored({ kind: 'ticket', title: 'Elsewhere', body: shapedTicketBody(), repo: path.dirname(repo), state: 'yellow', plan: { slug: 'x' } });
  assert.deepEqual(endedIn([mine]), [mine], 'until its work is over; another repository\'s run of that name is no matter');
});

test('a listed worktree that a live ticket\'s record names is that ticket\'s', (t) => {
  tempDeck(t);
  const { repo, mine } = aRepo(t);
  const other = aTicket(repo, 'w', { live: true }, { worktree: mine });
  const id = aTicket(repo, 'x', { parkedAt: ago(50) });
  const ends = () => {
    const system = aSystem([[20, 9, 'node', mine, true, 3001]]);
    stopServers(dueTickets(deckSnapshot(), { now: NOW, quietSince: new Map([[id, { at: ago(50), since: NOW - 50 * MINUTE }]]), heardSince: never }), system);
    return system.ended.length === 1;
  };
  assert.equal(ends(), false);
  store(other, (ticket) => Object.assign(ticket, { resolvedAt: ago(5), live: undefined }));
  assert.equal(ends(), true, 'a finished run claims nothing');
  store(id, (_, deck) => (deck.records[0].record.ticket = id));
  assert.equal(ends(), true, 'nor does its own older record');
});

test('a worktree known only by its branch\'s name is the ticket\'s when its record names it', (t) => {
  tempDeck(t);
  const { repo } = aRepo(t);
  const [named, tagged] = ['work-bar', 'work-baz'].map((name) => path.join(path.dirname(repo), name));
  execFileSync('git', ['worktree', 'add', '-q', '-b', 'fix/x-bar', named], { cwd: repo, stdio: 'pipe' });
  execFileSync('git', ['worktree', 'add', '-q', '-b', 'fix/x-baz', tagged], { cwd: repo, stdio: 'pipe' });
  fs.writeFileSync(path.join(repo, '.git', 'worktrees', 'work-baz', 'pilot-run'), 'x\n');
  const id = aTicket(repo, 'x', { resolvedAt: ago(5) });
  assert.deepEqual(endedIn([named, tagged]), [tagged]);
  store(id, (_, deck) => (deck.records[0].record.worktree = named));
  assert.deepEqual(endedIn([named, tagged]), [named, tagged]);
});

test('a path swapped after the store was read is still another ticket\'s', (t) => {
  tempDeck(t);
  const { repo, off } = aRepo(t);
  const swapped = path.join(path.dirname(repo), 'work-swapped');
  aTicket(repo, 'none', { resolvedAt: ago(5) }, { worktree: swapped });
  aTicket(repo, 'z', { live: true }, { worktree: off });
  const jobs = dueTickets(deckSnapshot(), { now: NOW, quietSince: new Map(), heardSince: never });
  fs.symlinkSync(off, swapped, 'junction');
  const system = aSystem([[20, 9, 'node', off, true, 3001]]);
  stopServers(jobs, system);
  assert.deepEqual(system.ended, []);
});

/**
 * What `stopServers` is given for `rows`, `[pid, parent, program, folder, marked, port?]`, each started at its pid;
 * a null folder is one the system will not tell. `ended` is every pid handed to the stop, which `how` answers.
 */
function aSystem(rows, how = () => 'ended') {
  const ended = [];
  return {
    ended,
    self: 1,
    table: () => rows.map(([pid, ppid, name, , , , command = name]) => ({ pid, ppid, name, command, ageS: 1 })),
    ports: () => new Map(rows.filter((row) => row[5]).map((row) => [row[0], [row[5]]])),
    facts: (pids) => new Map(rows.filter(([pid, , , dir]) => dir !== null && pids.includes(pid)).map(([pid, , , dir, byAgent]) => [pid, { dir, byAgent, started: pid }])),
    end: (asked) => {
      for (const { pid, started } of asked) assert.equal(started, pid);
      ended.push(...asked.map(({ pid }) => pid));
      return new Map(asked.map(({ pid }) => [pid, how(pid)]));
    },
  };
}

const job = ({ repo, off }, over = {}) => ({ ticket: 'itm_x', repo, slug: 'x', paths: [off], claims: [], rivals: [], stop: ago(5), ...over });
const PILOT = '"node" "C:/pilot/deck/daemon.mjs"';

test('whose server it is', (t) => {
  const at = aRepo(t);
  const { repo, mine, inner, off } = at;
  const web = path.join(mine, 'web');
  const system = aSystem([
    [10, 9, 'bash.exe', mine, false], // the wrapper above npm has no mark
    [11, 10, 'npm', mine, true],
    [12, 11, 'node.exe', web, true, 3000],
    [13, 12, 'node.exe', web, true],
    [14, 12, 'node.exe', web, false], // a child without the mark
    [15, 12, 'chrome.exe', web, true],
    [16, 15, 'node.exe', web, true], // under the browser
    [17, 12, 'claude.exe', web, true],
    [18, 12, 'node', web, true, undefined, `${PILOT}`],
    [8, 12, 'node.exe', web, true], // older than the parent whose number it names
    [19, 12, 'node.exe', repo, true], // a child that works elsewhere
    [20, 9, 'node', off, true, 3001],
    [30, 9, 'node', repo, true, 3002],
    [31, 9, 'node', inner, true, 3003],
    [32, 9, 'node', path.join(at.repo, '..'), true, 3004],
    [33, 9, 'node', mine, false, 3005],
    [34, 9, 'node', null, true, 3006, `node ${path.join(mine, 'server.js')}`],
    [35, 9, 'node', null, true, 3007, 'node server.js'],
    [36, 9, 'chrome', mine, true, 3008],
    [41, 9, 'pilot-deck-17.exe', mine, true, 3012],
    [37, 9, 'node', mine, true, 3009, PILOT],
    [38, 9, 'node', `${mine}-other`, true, 3010],
    [39, 9, 'node', mine, true, 3011, `${PILOT} --leash 4 `],
    [40, 9, 'node', mine, true], // listens on nothing
  ]);
  const [{ line }] = stopServers([job(at)], system);
  assert.deepEqual(system.ended.sort((a, b) => a - b), [11, 12, 13, 20, 39]);
  assert.deepEqual(line.replace('Dev servers: ', '').split('; '), [
    'stopped node on port 3000 in ' + web,
    'stopped node on port 3001 in ' + off,
    'stopped node on port 3011 in ' + mine,
    'left node on port 3005: you started it',
    'left node on port 3006: its folder could not be read',
    'left chrome on port 3008: it is a browser or an editor',
    'left pilot-deck-17 on port 3012: it is a browser or an editor',
    'left node on port 3009: it is part of pilot',
  ]);
});

test('this deck and what is above it are never stopped', (t) => {
  const at = aRepo(t);
  const system = aSystem([[1, 5, 'node', at.mine, true, 4000], [5, 9, 'node', at.mine, true, 4001], [6, 5, 'node', at.mine, true, 4002]]);
  stopServers([job(at)], system);
  assert.deepEqual(system.ended, [6]);
});

test('a record path that is or holds the main checkout is no worktree', (t) => {
  const at = aRepo(t);
  const system = aSystem([[20, 9, 'node', at.repo, true, 3001], [21, 9, 'node', path.dirname(at.repo), true, 3002], [22, 9, 'node', path.join(at.repo, 'web'), true, 3003]]);
  assert.equal(stopServers([job(at, { slug: 'none', paths: [at.repo, path.dirname(at.repo), 'work'] })], system)[0].line, null);
  assert.deepEqual(system.ended, []);
});

test('a record path is the ticket\'s only as a leftover of its own repository', (t) => {
  const at = aRepo(t);
  const { repo, mine } = at;
  const root = path.dirname(repo);
  const run = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' });
  const dir = (...parts) => {
    const made = path.join(root, ...parts);
    fs.mkdirSync(made, { recursive: true });
    return made;
  };
  const link = (name, to) => {
    fs.symlinkSync(to, path.join(root, name), 'junction');
    return path.join(root, name);
  };
  const other = dir('other');
  run(other, 'init', '-q');
  run(other, 'commit', '-q', '--allow-empty', '-m', 'base');
  run(other, 'worktree', 'add', '-q', path.join(root, 'work-theirs'));
  run(repo, 'worktree', 'add', '-q', '-b', 'feat/z', path.join(root, 'work-listed'));
  run(root, 'init', '-q', 'work-clone');
  const pointing = (name, to) => {
    fs.writeFileSync(path.join(dir(name), '.git'), to);
    return path.join(root, name);
  };
  const removed = pointing('work-removed', `gitdir: ${repo}/.git/worktrees/gone\n`);
  const never = [
    dir('work', 'web'), path.join(root, 'work-listed'), path.join(root, 'work-theirs'), dir('other', 'sub'), dir('work-clone', 'sub'), path.join(root, 'work-clone'),
    link('work-link', dir('work', 'src')), link('work-main', repo), dir('elsewhere'), dir('elsewhere', 'work-deep'), dir('work_x'), dir('work-off', 'sub'), path.join(root, 'work-missing'),
    pointing('work-odd', 'not a worktree'), pointing('work-far', `gitdir: ${repo}/.git/modules/gone`),
  ];
  const ends = (paths, folder = paths[0]) => {
    const system = aSystem([[20, 9, 'node', folder, true, 3001]]);
    stopServers([job(at, { slug: 'none', paths })], system);
    return system.ended.length === 1;
  };
  assert.deepEqual(never.filter((folder) => ends([folder])), []);
  assert.equal(ends([removed]), true, 'its own .git file is still there');
  assert.equal(ends([link('elsewhere-link', at.off)], at.off), true, 'a link to a leftover is that leftover');
  assert.equal(ends([mine]), false, 'git gives it to run x');

  const cwd = process.cwd();
  process.chdir(root);
  t.after(() => process.chdir(cwd));
  assert.equal(ends(['work-off'], at.off), false, 'a relative path could be anywhere');
  process.chdir(cwd);

  fs.writeFileSync(path.join(root, '.git'), `gitdir: ${repo}/.git/worktrees/gone\n`);
  assert.equal(ends([removed]), false, 'under another worktree');
  fs.rmSync(path.join(root, '.git'));
  dir('.git');
  for (const folder of [removed, at.off]) assert.equal(ends([folder]), false, 'inside another repository');
});

test('a listed worktree is the ticket\'s only while it is that worktree', (t) => {
  const at = aRepo(t);
  const root = path.dirname(at.repo);
  const run = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' });
  const other = path.join(root, 'other');
  run(root, 'init', '-q', other);
  run(other, 'commit', '-q', '--allow-empty', '-m', 'base');
  const own = path.join(root, 'own');
  fs.mkdirSync(own);
  let made = 0;
  // A worktree each: a path is resolved once in a process, as the deck's worker does once in a pass.
  const ends = (change, relative = 'false') => {
    const mine = path.join(root, `work-x${(made += 1)}`);
    run(at.repo, '-c', `worktree.useRelativePaths=${relative}`, 'worktree', 'add', '-q', '-b', `slice/x-s${made}`, mine);
    const folder = change(mine) ?? mine;
    const system = aSystem([[20, 9, 'node', folder, true, 3001]]);
    stopServers([job(at)], system);
    return system.ended.length === 1;
  };
  const swapped = (target) => (mine) => {
    fs.renameSync(mine, `${mine}-moved`);
    fs.symlinkSync(target, mine, 'junction');
    return target;
  };
  for (const relative of ['false', 'true']) {
    const theirs = path.join(root, `work-z-${relative}`);
    run(at.repo, '-c', `worktree.useRelativePaths=${relative}`, 'worktree', 'add', '-q', '-b', `feat/z-${relative}`, theirs);
    assert.deepEqual([own, theirs, at.repo].filter((target) => ends(swapped(target), relative)), [], `a link in its place, relative paths ${relative}`);
    assert.equal(ends(() => {}, relative), true, 'in its place');
    assert.equal(ends((mine) => fs.rmSync(path.join(mine, '.git')), relative), true, 'half removed');
    assert.equal(ends((mine) => fs.rmSync(mine, { recursive: true }), relative), true, 'gone');
  }
  assert.equal(ends((mine) => {
    const target = path.join(root, 'own-2');
    fs.mkdirSync(target);
    swapped(target)(mine);
    pathKey(mine); // resolved while the link was there
    fs.unlinkSync(mine);
    return target;
  }), false, 'a link in its place, gone again');
  assert.equal(ends((mine) => {
    fs.rmSync(mine, { recursive: true });
    run(other, 'worktree', 'add', '-q', mine);
  }), false, 'another repository\'s worktree in its place');
});

test('a worktree of a bare repository is its ticket\'s', (t) => {
  const at = aRepo(t);
  const [bare, mine] = ['bare.git', 'bare-x'].map((name) => path.join(path.dirname(at.repo), name));
  execFileSync('git', ['clone', '-q', '--bare', at.repo, bare], { stdio: 'pipe' });
  execFileSync('git', ['worktree', 'add', '-q', mine, 'feat/x'], { cwd: bare, stdio: 'pipe' });
  const system = aSystem([[20, 9, 'node', mine, true, 3001]]);
  stopServers([job(at, { repo: bare })], system);
  assert.deepEqual(system.ended, [20]);
});

test('a worktree that holds the main checkout is nobody\'s', (t) => {
  const at = aRepo(t);
  const main = path.join(at.mine, 'main');
  fs.renameSync(at.repo, main);
  execFileSync('git', ['worktree', 'repair', at.mine], { cwd: main, stdio: 'pipe' });
  const system = aSystem([[20, 9, 'node', path.join(at.mine, 'web'), true, 3001]]);
  stopServers([job(at, { repo: main })], system);
  assert.deepEqual(system.ended, []);
});

test('a repository inside a leftover is left, and named', (t) => {
  const at = aRepo(t);
  const inside = path.join(at.off, 'clone', 'web');
  fs.mkdirSync(inside, { recursive: true });
  fs.mkdirSync(path.join(at.off, 'clone', '.git'));
  const system = aSystem([[20, 9, 'node', at.off, true, 3001], [21, 20, 'node', inside, true, 3002]]);
  const [{ line }] = stopServers([job(at)], system);
  assert.deepEqual(system.ended, [20]);
  assert.match(line, /left node on port 3002: it is in another repository$/);
});

test('in a worktree git lists only another worktree is left', (t) => {
  const at = aRepo(t);
  const [clone, sub, linked] = ['web', 'sub', 'linked'].map((name) => path.join(at.mine, name));
  execFileSync('git', ['init', '-q', clone], { stdio: 'pipe' });
  execFileSync('git', ['commit', '-q', '--allow-empty', '-m', 'base'], { cwd: clone, stdio: 'pipe' });
  execFileSync('git', ['worktree', 'add', '-q', linked], { cwd: clone, stdio: 'pipe' });
  fs.mkdirSync(sub);
  fs.writeFileSync(path.join(sub, '.git'), 'gitdir: ../../work/.git/worktrees/x/modules/sub\n');
  const system = aSystem([[20, 9, 'node', clone, true, 3001], [21, 9, 'node', sub, true, 3002], [22, 20, 'node', linked, true, 3003]]);
  const [{ line }] = stopServers([job(at)], system);
  assert.deepEqual(system.ended, [20, 21]);
  assert.match(line, /; left node on port 3003: it is in another repository$/);
});

test('git is asked once for a repository, and only its jobs miss when it cannot answer', (t) => {
  const at = aRepo(t);
  const asked = [];
  const view = (cwd) => gitView(cwd, { run: (args) => (asked.push(args[0]), git(cwd, ...args)) });
  const jobs = ['x', 'y', 'z-s1', 'none'].map((slug) => job(at, { ticket: slug, slug }));
  assert.equal(stopServers(jobs, { ...aSystem([]), view }).length, 4);
  assert.deepEqual(asked.sort(), ['for-each-ref', 'worktree']);

  t.mock.method(console, 'error', () => {});
  let failed = 0;
  const broken = () => () => {
    failed += 1;
    throw new Error('not a repository');
  };
  assert.deepEqual(stopServers([...jobs, job(at, { ticket: 'elsewhere', repo: path.join(at.repo, 'no such folder') })], { ...aSystem([]), view: broken }).map((each) => each.ticket), ['elsewhere']);
  assert.equal(failed, 1);
});

/** `tickServers` over `system`, with a memory of its own as a deck just started has. */
function aDeck(system, over = {}) {
  const told = [];
  const state = { running: false, quietSince: new Map(), looks: new Map() };
  const tick = () => tickServers({ scratch: false, now: () => NOW, heardSince: never, state, announce: (why) => told.push(why), stop: async (jobs) => stopServers(jobs, system), ...over });
  return { told, tick };
}

test('the ticket says it once, and a restart catches what was missed', async (t) => {
  tempDeck(t);
  const at = aRepo(t);
  const { mine } = at;
  const closed = aTicket(at.repo, 'x', { resolvedAt: ago(500) }); // closed before this deck's first pass
  const empty = aTicket(at.repo, 'y', { resolvedAt: ago(500) });
  const system = aSystem([[10, 9, 'node', mine, true, 3000], [11, 9, 'node', mine, true, 3001], [12, 9, 'node', mine, false, 3002]], (pid) => (pid === 11 ? 'Access is denied' : 'ended'));
  const { told, tick } = aDeck(system);

  await tick();
  const lines = stored(closed).replies;
  assert.deepEqual(lines.map(({ from, event, text }) => [from, event, text]), [['pilot', 'servers-stopped',
    `Dev servers: stopped node on port 3000 in ${mine}; left node on port 3002: you started it; left node on port 3001: Access is denied`]]);
  assert.deepEqual(stored(empty).replies, []);
  const onDisk = storedDeck().items;
  for (const id of [closed, empty]) assert.equal(onDisk.find((item) => item.id === id).serversStopped, ago(500));

  await tick();
  assert.equal(stored(closed).replies.length, 1);
  assert.deepEqual(system.ended, [10, 11], 'not looked for again');
  assert.deepEqual(told, ['servers-stopped']);
});

test('three failed looks are told and end it', async (t) => {
  tempDeck(t);
  t.mock.method(console, 'error', () => {});
  const { repo } = aRepo(t);
  const id = aTicket(repo, 'x', { resolvedAt: ago(5) });
  const { tick } = aDeck(aSystem([]), { stop: async () => { throw new Error('netstat named no listener'); } });
  for (const lines of [0, 0, 1, 1]) {
    await tick();
    assert.equal(stored(id).replies.length, lines);
  }
  assert.equal(stored(id).replies[0].text, 'could not read the process list, so no server was stopped');
});

test('a scratch deck leaves servers alone', async (t) => {
  tempDeck(t);
  const at = aRepo(t);
  aTicket(at.repo, 'x', { resolvedAt: ago(5) });
  const looks = [];
  const stop = async (jobs) => (looks.push(jobs.length), []);
  for (const env of [{}, { PILOT_STOP_SERVERS: '0' }]) await aDeck(null, { scratch: true, env, stop }).tick();
  assert.deepEqual(looks, []);
  await aDeck(null, { scratch: true, env: { PILOT_STOP_SERVERS: '1' }, stop }).tick();
  assert.deepEqual(looks, [1]);
});
