/**
 * standing-lander S2 (spec 1, 2, 8, 9): the deck starts one restricted lander per repository while a signed gate2 is
 * due there, never the pilot. Every spawn is a stub (the Windows CI spawn ceiling); every test takes its own store.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { KIND_GATE2, SIGN_OFF } from '../items.mjs';
import { ensureLander, landerArgs } from '../lander.mjs';
import { landerDue } from '../landing-replies.mjs';
import { callTool } from '../server-tools.mjs';
import { addReply, listItems, postItem } from '../store.mjs';
import { tempDeck, withTicket } from '../testUtils.mjs';

const CLAUDE = path.resolve(os.tmpdir(), 'no-such-claude', process.platform === 'win32' ? 'claude.exe' : 'claude');

function aRepo(t) {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-lander-repo-'));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  fs.mkdirSync(path.join(repo, '.git'));
  return repo;
}

function aHome(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-lander-home-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  return home;
}

/** A gate2 in `repo`, signed unless `signed` is false. */
function aGate2(repo, { signed = true } = {}) {
  const evidence = withTicket({ pr: '#590', sha: '0305827' }, repo, 'yellow');
  const gate = postItem({ kind: KIND_GATE2, title: 'Gate 2', body: 'Walk it.', repo, author: 'qa', ...evidence });
  if (signed) addReply(gate.id, SIGN_OFF);
  return gate;
}

/** Until the clock moves on a millisecond, so a later write never shares a stamp with an earlier one. */
function tick() {
  const at = Date.now();
  while (Date.now() === at);
}

/**
 * A stub spawn: each call is recorded with the brief its stdin took, and returns a child whose pid stays live until
 * the test ends it with `exit`. `alive` answers for those pids alone.
 */
function aSpawn(t, env = { PATH: '' }) {
  const calls = [];
  const live = new Set();
  let next = 40_000;
  const spawn = (command, args, options) => {
    const child = new EventEmitter();
    child.pid = (next += 1);
    live.add(child.pid);
    const call = { command, args, options, brief: '', child };
    child.stdin = { on() {}, end(text) { call.brief = text; } };
    child.exit = () => { live.delete(child.pid); child.emit('exit', 0, null); };
    calls.push(call);
    return child;
  };
  const deps = { spawn, env, claude: CLAUDE, home: aHome(t), alive: (pid) => live.has(pid) };
  return { calls, deps };
}

const seqLines = (repo) => listItems()
  .filter((item) => item.repo === repo)
  .flatMap((item) => item.replies ?? [])
  .filter((message) => message.from === 'deck' && typeof message.seq === 'number');

test('a press with none live starts one: argv the fixed list, cwd the repo, no key, nothing said to the pilot', (t) => {
  tempDeck(t);
  const repo = aRepo(t);
  const gate = aGate2(repo);
  const { calls, deps } = aSpawn(t, { PATH: '', ANTHROPIC_API_KEY: 'sk-test', anthropic_auth_token: 'x' });

  assert.deepEqual(ensureLander(repo, deps), { started: true });

  assert.equal(calls.length, 1, 'one spawn');
  const [{ command, args, options, brief }] = calls;
  assert.equal(command, CLAUDE);
  assert.deepEqual(args.slice(0, 4), ['-p', '--restricted', '--agent', 'pilot:pilot-lander'], 'the next test pins the rest word for word');
  assert.equal(options.cwd, repo);
  assert.equal(options.shell, false);
  assert.equal(options.env.ANTHROPIC_API_KEY, undefined, 'the API key is dropped');
  assert.equal(options.env.anthropic_auth_token, undefined, 'whatever its case');
  assert.equal(options.env.PILOT_LANDER, '1');
  assert.equal(options.env.PILOT_DECK_NO_RUN, '1');
  assert.equal(brief, `Land these signed gate2s, oldest first: ${gate.id}.`);
  assert.deepEqual(seqLines(repo).filter((line) => /lander/i.test(line.text)), [], 'no line names a lander to the pilot');
});

test('the argv is spec 8 and L9 word for word, the settings deny what L9 denies', (t) => {
  const home = aHome(t);
  const args = landerArgs('C:\\work\\app', home);
  const settingsFile = args[5];
  assert.equal(path.dirname(settingsFile), path.join(home, '.claude', 'pilot'));
  assert.match(path.basename(settingsFile), /^lander-[0-9a-f]{8}\.json$/);
  assert.deepEqual(args, [
    '-p', '--restricted', '--agent', 'pilot:pilot-lander', '--settings', settingsFile,
    '--tools', 'Read,Grep,Glob,Edit,Bash,Skill',
    '--allowedTools',
    'mcp__plugin_pilot_deck__deck_read', 'mcp__plugin_pilot_deck__deck_reply', 'mcp__plugin_pilot_deck__deck_post',
    'mcp__plugin_pilot_deck__deck_wait',
    'Bash(pilot landing *)', 'Bash(pilot checks *)', 'Bash(pilot lander *)',
    'Edit(//c/work/app-land-*/**)', 'Skill',
    '--permission-mode', 'dontAsk', '--output-format', 'json',
  ]);
  const settings = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
  assert.deepEqual(settings.permissions.deny, [
    'mcp__plugin_pilot_deck__deck_resolve', 'mcp__plugin_pilot_deck__deck_ticket', 'mcp__plugin_pilot_chrome-devtools',
    'Write', 'NotebookEdit', 'WebFetch', 'WebSearch', 'Agent', 'SendMessage', 'PowerShell',
    'Bash(git push*)', 'Bash(pilot land)', 'Bash(pilot sync*)',
  ]);
  assert.equal(settings.permissions.allow, undefined, 'no allow rule beyond the argv');
  assert.doesNotMatch(JSON.stringify([args, settings]), /bypassPermissions|--bare/);

  assert.ok(landerArgs('/srv/app', home).includes('Edit(//srv/app-land-*/**)'), 'a POSIX checkout');
  assert.notEqual(landerArgs('/srv/other', home)[5], landerArgs('/srv/app', home)[5], 'one settings file per repository');
  assert.throws(() => landerArgs('/srv/a*b', home), /Edit rule/, 'a glob in the path never widens the rule');
});

test('the lander cannot write a run record', (t) => {
  const args = landerArgs('C:\\work\\app', aHome(t));
  const allowed = args.slice(args.indexOf('--allowedTools') + 1, args.indexOf('--permission-mode'));
  assert.ok(!allowed.includes('mcp__plugin_pilot_deck__deck_status'), 'deck_status is not allowed (A12)');
});

test('a second press starts none while the lander lives; its exit starts the next with both ids in press order', (t) => {
  tempDeck(t);
  const repo = aRepo(t);
  const first = aGate2(repo);
  const { calls, deps } = aSpawn(t);
  ensureLander(repo, deps);

  const second = aGate2(repo);
  assert.deepEqual(ensureLander(repo, deps), { started: false, why: `lander ${calls[0].child.pid} is live` });
  assert.equal(calls.length, 1, 'no second spawn');

  calls[0].child.exit();
  assert.equal(calls.length, 2, 'the exit starts the next');
  assert.equal(calls[1].brief, `Land these signed gate2s, oldest first: ${first.id}, ${second.id}.`);
});

test('no signed gate2, no start; PILOT_DECK_NO_START, no start', (t) => {
  tempDeck(t);
  const repo = aRepo(t);
  aGate2(repo, { signed: false });
  const { calls, deps } = aSpawn(t);

  assert.deepEqual(landerDue(listItems(), repo), []);
  assert.deepEqual(ensureLander(repo, deps), { started: false, why: 'no signed gate2 is due' });

  aGate2(repo);
  assert.equal(ensureLander(repo, { ...deps, env: { PATH: '', PILOT_DECK_NO_START: '1' } }).started, false);
  assert.equal(calls.length, 0, 'nothing spawned');
});

test('a crash loop stops at 3 with one Needs attention line, and the next Sign off starts afresh', (t) => {
  tempDeck(t);
  const repo = aRepo(t);
  const gate = aGate2(repo);
  const { calls, deps } = aSpawn(t);

  ensureLander(repo, deps);
  for (let n = 0; n < 3; n += 1) calls.at(-1).child.exit();
  assert.equal(calls.length, 3, 'no 4th spawn after 3 moveless exits');
  assert.equal(ensureLander(repo, deps).started, false, 'nor on the next call');
  const attention = seqLines(repo).filter((line) => /^Needs attention:/.test(line.text));
  assert.equal(attention.length, 1, 'one line');
  assert.ok(attention[0].text.includes(repo), 'naming the repository');
  assert.ok(listItems().find((item) => item.id === gate.id).replies.some((reply) => reply.seq === attention[0].seq), 'on the due gate2');

  tick();
  aGate2(repo);
  assert.equal(ensureLander(repo, deps).started, true, 'a fresh press lifts the cap');
  assert.equal(calls.length, 4);
});

test('a record whose pid is dead is no lander: the next call starts one', (t) => {
  tempDeck(t);
  const repo = aRepo(t);
  aGate2(repo);
  const { calls, deps } = aSpawn(t);
  ensureLander(repo, deps);

  assert.equal(ensureLander(repo, { ...deps, alive: () => false }).started, true, 'gone without an exit heard (a daemon restart)');
  assert.equal(calls.length, 2);
});

test('a start the record cannot hold is killed, and nothing is claimed', (t) => {
  tempDeck(t);
  const repo = aRepo(t);
  aGate2(repo);
  const { calls, deps } = aSpawn(t);
  let killed = 0;
  const spawn = (...args) => Object.assign(deps.spawn(...args), { pid: undefined, kill: () => { killed += 1; } });

  ensureLander(repo, { ...deps, spawn });
  calls[0].child.emit('spawn'); // the pid is due by now, and there is none to record
  assert.equal(killed, 1, 'no unrecorded lander is left running');
  assert.equal(ensureLander(repo, deps).started, true, 'the next call starts one');
  assert.equal(calls.length, 2);
});

test('an exit after a move is no crash: the count starts over', (t) => {
  tempDeck(t);
  const repo = aRepo(t);
  const gate = aGate2(repo);
  const { calls, deps } = aSpawn(t);

  ensureLander(repo, deps);
  calls[0].child.exit();
  calls[1].child.exit();
  callTool('deck_reply', { id: gate.id, text: 'Resolving', author: 'pilot:pilot-lander' }, { spawn: () => { throw new Error('nothing spawns'); }, env: {} });
  calls[2].child.exit();
  calls[3].child.exit();
  assert.equal(calls.length, 5, 'a move between the second and third exit resets the count');
});
