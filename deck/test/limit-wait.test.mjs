/**
 * usage-limit-wait S1 (spec 1 to 5, 7, 8, 11): the deck's three kinds of agent through a refusal by the usage limit. The
 * agents are stubs that print an ending the real `claude` printed; each test takes its own store.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { limitHold } from '../agent-ending.mjs';
import { retryExplorers, summonExplorer, withLiveExplorers } from '../explorer-summons.mjs';
import { KIND_GATE2, SIGN_OFF } from '../items.mjs';
import { ensureLander, reconcileLanders } from '../lander.mjs';
import { eventsOf, noteRight, openRight, rightsOf } from '../rights.mjs';
import { isRunning } from '../runs.mjs';
import { tickRights } from '../self-righter.mjs';
import { readLander } from '../store-landers.mjs';
import { addReply, closeItem, fallbackDue, listItems, postItem, postSteps } from '../store.mjs';
import { tempDeck, withTicket } from '../testUtils.mjs';
import { agentSpawn } from './lib/agent-spawn.mjs';

const MINUTE = 60_000;
const CLAUDE = path.resolve(os.tmpdir(), 'no-such-claude', process.platform === 'win32' ? 'claude.exe' : 'claude');
const recorded = (name) => fs.readFileSync(new URL(`./fixtures/endings/${name}.json`, import.meta.url), 'utf8');
const REFUSED = recorded('five-hour');
const FAILED = recorded('bad-request');

const tempDir = (t, name) => {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), name)));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }));
  return dir;
};

/**
 * Stub agents. Each call's `ends(text)` prints `text` where the agent's output goes, `at` a time, and exits; `clock.shift` moves the
 * deck's time on. With `late`, one begins only when told.
 */
function agents(t, given) {
  const { calls, spawn: start, alive } = agentSpawn(given);
  const clock = { shift: 0 };
  const spawn = (command, args, options, brief) => {
    const child = start(command, args, options, brief);
    const call = calls.at(-1);
    call.ends = (text, at = Date.now()) => {
      const [, out] = options.stdio;
      if (Number.isInteger(out)) {
        if (text !== '') fs.writeSync(out, text);
        fs.futimesSync(out, new Date(at), new Date(at));
        fs.closeSync(out);
      }
      call.exit(1);
    };
    return child;
  };
  const deps = { spawn, env: { PATH: '' }, claude: CLAUDE, home: tempDir(t, 'pilot-limit-home-'), alive, now: () => Date.now() + clock.shift };
  return { calls, clock, deps };
}

/** A right on a repository with no git behind it. */
function aRight(t) {
  const repo = path.join(tempDir(t, 'pilot-limit-right-'), 'repo');
  const cause = { kind: 'problem', branch: 'ann-pilot', base: 'a'.repeat(40), text: 'the total is off by one' };
  const { id, refused } = openRight(repo, cause, { addWorktree: ({ worktree }) => fs.mkdirSync(worktree, { recursive: true }) });
  assert.ok(id, refused);
  return id;
}

/** A signed gate2, and the repository a lander is due in. */
function aSignedGate2(t) {
  const repo = tempDir(t, 'pilot-limit-repo-');
  fs.mkdirSync(path.join(repo, '.git'));
  const gate = postItem({ kind: KIND_GATE2, title: 'Gate 2', body: 'Walk it.', repo, author: 'qa', ...withTicket({ pr: '#590', sha: '0305827' }, repo, 'yellow') });
  addReply(gate.id, SIGN_OFF);
  return repo;
}

const typesOf = (id) => eventsOf(id).map(({ type }) => type);
const attention = () => listItems().flatMap((item) => item.replies ?? []).filter(({ text }) => /^Needs attention:/.test(text));

test('a self-right refused for the usage limit waits, and starts again by itself', async (t) => {
  tempDeck(t);
  const id = aRight(t);
  const { calls, clock, deps } = agents(t);
  const logged = [];
  const tick = () => tickRights({ ...deps, log: (line) => logged.push(line) });

  await tick();
  calls[0].ends(REFUSED);
  for (let i = 0; i < 5; i += 1, clock.shift += MINUTE) await tick();
  assert.equal(calls.length, 1, 'five ticks, one start');
  assert.equal(typesOf(id).filter((type) => type === 'limited').length, 1, 'the refusal is noted once');
  assert.ok(!typesOf(id).includes('stopped'));
  assert.deepEqual(logged, [], 'no line a minute while it waits');

  clock.shift = 14 * MINUTE;
  await tick();
  assert.equal(calls.length, 1, 'none during the wait');
  clock.shift = 16 * MINUTE;
  await tick();
  assert.equal(calls.length, 2, 'the second once it is over');
  assert.equal(calls[1].options.detached, true, 'and it outlives the deck');
});

test('real failures still stop a self-right, whatever refusals lie between them', async (t) => {
  tempDeck(t);
  const { calls, clock, deps } = agents(t);
  /** Runs one agent to each ending in turn, an hour apart, and answers the right's event types. */
  const through = async (id, endings) => {
    for (const ending of endings) {
      await tickRights(deps);
      if (ending === 'save') {
        noteRight(id, { type: 'saved', head: 'b'.repeat(40) });
        calls.at(-1).ends(REFUSED);
      } else calls.at(-1).ends(ending);
      clock.shift += 60 * MINUTE;
      await tickRights({ ...deps, env: { ...deps.env, PILOT_DECK_NO_START: '1' }, log: () => {} }); // judged, none started
    }
    return typesOf(id);
  };
  const id = aRight(t);
  assert.equal((await through(id, [FAILED, REFUSED, FAILED])).includes('stopped'), false, 'two failures and a refusal');
  assert.ok((await through(id, [FAILED])).includes('stopped'), 'the third failure');

  const saver = aRight(t);
  assert.equal((await through(saver, [FAILED, FAILED, 'save', FAILED, FAILED])).includes('stopped'), false, 'a save before the refusal leaves the count at 0');
  assert.ok((await through(saver, [FAILED])).includes('stopped'));

  const older = aRight(t);
  for (let i = 0; i < 3; i += 1) noteRight(older, { type: 'started', role: 'fix', round: 1, pid: 30_000 + i });
  await tickRights(deps);
  assert.ok(typesOf(older).includes('stopped'), 'a start stored before endings were kept counts');
});

test("a stopped self-right's report quotes the last agent's last words", async (t) => {
  const words = `${'x'.repeat(400)} I could not find the cause`;
  const saying = (result) => JSON.stringify({ ...JSON.parse(FAILED), result });
  const cases = [
    ['a long answer', saying(words), /last words:\n\n> x+ I could not find the cause\n/],
    ['a credential', saying(`the key is ghp_${'a1B2'.repeat(9)}`), /last words:\n\n> its output was withheld/],
    ['nothing at all', '', /The last agent left no words\./],
  ];
  for (const [what, text, seen] of cases) {
    await t.test(what, async (tt) => {
      tempDeck(tt);
      aRight(tt);
      const { calls, deps } = agents(tt);
      for (let i = 0; i < 3; i += 1) {
        await tickRights(deps);
        calls[i].ends(text);
      }
      await tickRights(deps); // stops it
      await tickRights(deps); // reports it
      const [report] = listItems().filter(({ body }) => /Self-right [0-9a-f]{12}\.$/.test(body));
      assert.match(report.body, seen);
      assert.ok(!report.body.includes('x'.repeat(301)) && !report.body.includes('ghp_'), 'short, and no credential');
    });
  }
});

test('a refused lander waits, uncounted, and starts with no press', async (t) => {
  tempDeck(t);
  const repo = aSignedGate2(t);
  const { calls, clock, deps } = agents(t);
  const tick = () => reconcileLanders({ ...deps, table: () => [] });

  await tick();
  for (let refusals = 1; refusals <= 5; refusals += 1) {
    calls.at(-1).ends(REFUSED, deps.now());
    await tick();
    assert.equal(calls.length, refusals, 'none during the wait');
    clock.shift += 16 * MINUTE;
    await tick();
    assert.equal(calls.length, refusals + 1, 'one when it is over');
  }
  assert.deepEqual(attention(), []);
  const { moveless, pid, startedAt } = readLander(repo);
  assert.equal(moveless, 0);

  // The last one's pid goes to another agent started in the same minute, which even the process list takes for the lander.
  calls.at(-1).ends(REFUSED, deps.now());
  clock.shift += 61 * MINUTE;
  const rows = [{ pid, ppid: 1, name: 'claude.exe', command: 'claude', ageS: (deps.now() - Date.parse(startedAt)) / 1000 }];
  const killed = [];
  await reconcileLanders({ ...deps, alive: () => true, read: async () => rows, kill: (other) => killed.push(other) });
  assert.deepEqual([killed, calls.length], [[], 7], 'that agent is left alone, and the next lander starts');
});

test("a refusal read past the lander's idle end is no idle end", async (t) => {
  tempDeck(t);
  const repo = aSignedGate2(t);
  const { calls, clock, deps } = agents(t);
  ensureLander(repo, { ...deps, now: () => new Date(deps.now()) });
  clock.shift = 56 * MINUTE;
  calls[0].ends(REFUSED);
  assert.equal(calls.length, 2, 'the refusal is 56 minutes old, so the next starts at once, with no news');
});

test("another agent's wait does not count a lander's one crash again", async (t) => {
  tempDeck(t);
  const repo = aSignedGate2(t);
  aRight(t);
  const { calls, clock, deps } = agents(t);
  await tickRights(deps);
  await reconcileLanders({ ...deps, table: () => [] });
  calls[0].ends(REFUSED);
  await tickRights(deps); // the wait starts
  calls[1].ends(FAILED);
  for (let i = 0; i < 5; i += 1, clock.shift += MINUTE) await reconcileLanders({ ...deps, table: () => [] });
  assert.deepEqual(attention(), []);
  const { moveless, counted, pid, startedAt } = readLander(repo);
  assert.deepEqual([moveless, counted], [1, true], 'the store says it is counted, so a restarted deck knows');
  clock.shift = 16 * MINUTE;
  // Its pid is another agent's by now, started in the same minute, so even the process list takes it for the lander.
  const rows = [{ pid, ppid: 1, name: 'claude.exe', command: 'claude', ageS: (deps.now() - Date.parse(startedAt)) / 1000 }];
  await reconcileLanders({ ...deps, alive: () => true, read: async () => rows });
  assert.equal(calls.length, 3, 'it starts after the wait');
});

/** A steps thread the explorer owns, with one reply. `overdue` is what the fallback would hand the pilot now, `lines` the deck's own. */
function aStepsThread(t) {
  const repo = tempDir(t, 'pilot-limit-steps-');
  const { ticket } = withTicket({}, repo, 'green');
  const { id } = postSteps({ ticket, repo, title: 'Human steps', steps: [{ text: 'Set STRIPE_KEY in Vercel.' }] });
  addReply(id, 'Which project?');
  return {
    id,
    overdue: () => fallbackDue(repo, Date.now(), withLiveExplorers(() => 0)).overdue,
    lines: () => listItems().find((item) => item.id === id).replies.filter(({ author }) => author === 'deck'),
  };
}

/** What the ask fence of `brief` holds. */
const askIn = (brief) => brief.split('````ask\n')[1].split('\n````')[0];

/** Turns the test's clock, with the deck's look at each minute. */
function aClock(t, deps) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  return (minutes) => {
    for (let i = 0; i < minutes; i += 1) {
      t.mock.timers.tick(MINUTE);
      retryExplorers(deps);
    }
  };
}

test('a refused explorer keeps the replies, says so once, and answers them all after the wait', (t) => {
  tempDeck(t);
  const { id, overdue, lines } = aStepsThread(t);
  const { calls, deps } = agents(t);
  const pass = aClock(t, deps);

  assert.equal(summonExplorer(id, deps).started, true);
  calls[0].ends(REFUSED);
  pass(6); // past the 5 minutes after which a dead explorer's reply is the pilot's
  assert.deepEqual(overdue(), []);
  addReply(id, 'And which region?');
  assert.equal(summonExplorer(id, deps).started, false, 'a second reply starts none');
  pass(8);
  assert.deepEqual([calls.length, overdue().length], [1, 0]);

  pass(2);
  assert.equal(calls.length, 2, 'it tries again by itself');
  calls[1].ends(REFUSED);
  assert.equal(lines().length, 1, 'one line over two refusals');
  assert.match(lines()[0].text, /5-hour limit/);
  assert.deepEqual(overdue(), []);

  pass(16);
  assert.equal(calls.length, 3);
  for (const text of ['Which project?', 'And which region?']) assert.ok(askIn(calls[2].brief).includes(text), `the ask holds ${text}`);
  calls[2].ends(FAILED);
  assert.equal(overdue().length, 2, 'one that fails another way leaves them to the pilot, as today');
});

test('a waiting thread that finds both explorers busy keeps its reply and gets the next free one', (t) => {
  tempDeck(t);
  const threads = [aStepsThread(t), aStepsThread(t), aStepsThread(t)];
  const { calls, deps } = agents(t);
  const pass = aClock(t, deps);
  summonExplorer(threads[0].id, deps);
  calls[0].ends(REFUSED);
  for (const { id } of threads.slice(1)) assert.equal(summonExplorer(id, deps).limited, true);

  pass(16);
  assert.equal(calls.length, 3, 'two at once after the wait');
  pass(2);
  assert.deepEqual(threads[2].overdue(), [], 'the third is not handed to the pilot');
  calls[1].ends(recorded('success'));
  pass(1);
  assert.equal(calls.length, 4);
  assert.ok(calls[3].brief.includes(threads[2].id));
  for (const call of calls.slice(2)) call.ends(recorded('success'));
});

test('a retry that cannot start lets go', (t) => {
  tempDeck(t);
  const { id, overdue } = aStepsThread(t);
  const { calls, deps } = agents(t);
  const pass = aClock(t, deps);
  summonExplorer(id, deps);
  calls[0].ends(REFUSED);
  pass(16);
  calls[1].fail(new Error('spawn ENOENT'));
  assert.deepEqual(overdue().map(({ text }) => text), ['Which project?'], 'the pilot has it');

  addReply(id, 'And which region?');
  assert.equal(summonExplorer(id, deps).started, true);
  const ask = askIn(calls[2].brief);
  assert.ok(ask.includes('And which region?') && !ask.includes('Which project?'), 'and no later explorer is asked again');
  calls[2].ends(recorded('success'));
});

test('a thread closed while its explorer waits starts nothing', (t) => {
  tempDeck(t);
  const { id } = aStepsThread(t);
  const { calls, deps } = agents(t);
  const pass = aClock(t, deps);
  summonExplorer(id, deps);
  calls[0].ends(REFUSED);
  closeItem(id);
  pass(20);
  assert.equal(calls.length, 1);
});

test('nothing is started twice between the ask and the pid', async (t) => {
  tempDeck(t);
  const id = aRight(t);
  const repo = aSignedGate2(t);
  const { calls, deps } = agents(t, { late: true });
  const both = async () => {
    await tickRights(deps);
    ensureLander(repo, { ...deps, now: () => new Date() });
    await reconcileLanders({ ...deps, table: () => [] });
  };
  await both();
  await both();
  assert.equal(calls.length, 2, 'one self-right agent and one lander');
  for (const call of calls) call.begin();
  await both();
  assert.equal(calls.length, 2);
  assert.equal(eventsOf(id).find(({ type }) => type === 'started').pid, calls[0].child.pid);
  assert.equal(readLander(repo).pid, calls[1].child.pid);
});

/** An agent for the restart test: it takes its brief, waits for `<dir>/go`, prints the refusal and exits. */
const AGENT = `
const fs = require('node:fs');
const [dir, refusal] = process.argv.slice(1);
process.stdin.resume();
const end = Date.now() + 120_000;
const look = () => {
  if (Date.now() > end) process.exit(3);
  if (!fs.existsSync(dir + '/go')) return void setTimeout(look, 50);
  process.stdout.write(fs.readFileSync(refusal, 'utf8'), () => process.exit(1));
};
look();`;

/** A deck, for the restart test: it starts the right's agent and one that does not outlive it, and exits. */
const FIRST_DECK = `
const [dir, refusal, agent, claude, urls] = process.argv.slice(2);
const { rights, starter, headless, righter } = JSON.parse(urls);
const { eventsOf, rightsOf } = await import(rights);
const { startProgram } = await import(starter);
const { startHeadless } = await import(headless);
const { tickRights } = await import(righter);
const spawn = (cmd, args, options, input) => startProgram(process.execPath, ['-e', agent, dir, refusal], { ...options, cwd: dir }, input);
const { PILOT_DECK_NO_START, ...env } = process.env; // the suite's own lock, and every agent here is a stub
const deps = { spawn, claude, home: dir, env };
const { child } = startHeadless({ agent: 'x', tools: 'Read', allowedTools: ['Read'], settingsFile: 'x.json', cwd: dir, brief: '' }, deps);
child.on('spawn', async () => {
  await tickRights(deps);
  const [{ id }] = rightsOf();
  const wait = () => {
    const started = eventsOf(id).find(({ type }) => type === 'started');
    if (!started) return void setTimeout(wait, 20);
    process.stdout.write(JSON.stringify({ attached: child.pid, outlives: started.pid }), () => process.exit(0));
  };
  wait();
});`;

test('a restarted deck adopts the live self-right agent and reads how it ended', async (t) => {
  tempDeck(t);
  const id = aRight(t);
  const dir = tempDir(t, 'pilot-limit-restart-');
  const urls = Object.fromEntries(Object.entries({ rights: 'rights', starter: 'starter', headless: 'headless-start', righter: 'self-righter' })
    .map(([name, file]) => [name, new URL(`../${file}.mjs`, import.meta.url).href]));
  const refusal = fileURLToPath(new URL('./fixtures/endings/five-hour.json', import.meta.url));
  const deck = path.join(dir, 'deck.mjs');
  fs.writeFileSync(deck, FIRST_DECK);
  const out = fs.openSync(path.join(dir, 'out'), 'w'); // a pipe would be held open by the agent that runs on
  const first = spawnSync(process.execPath, [deck, dir, refusal, AGENT, CLAUDE, JSON.stringify(urls)], { stdio: ['ignore', out, out], timeout: 60_000, windowsHide: true });
  fs.closeSync(out);
  const said = fs.readFileSync(path.join(dir, 'out'), 'utf8');
  assert.equal(first.status, 0, said);
  const pids = JSON.parse(said);
  t.after(() => { for (const pid of Object.values(pids)) if (isRunning(pid)) process.kill(pid); });

  /** Until `holds` does, 30 s at most. */
  const until = async (holds) => {
    for (const end = Date.now() + 30_000; !holds() && Date.now() < end;) await sleep(50);
    assert.ok(holds());
  };
  if (process.platform === 'win32') await until(() => !isRunning(pids.attached)); // elsewhere a child outlives its parent
  assert.ok(isRunning(pids.outlives), 'the right agent runs on');

  const { calls, deps } = agents(t);
  const tick = () => tickRights({ ...deps, alive: isRunning });
  await tick();
  assert.equal(calls.length, 0, 'the process list places its stored pid and start, so none is started beside it');
  assert.deepEqual(typesOf(id).filter((type) => type === 'limited'), []);

  fs.writeFileSync(path.join(dir, 'go'), '');
  await until(() => !isRunning(pids.outlives));
  await tick();
  await tick();
  assert.equal(typesOf(id).filter((type) => type === 'limited').length, 1);
  assert.ok(limitHold() !== null);
  assert.equal(calls.length, 0, 'and the wait holds');
  assert.equal(rightsOf()[0].state, 'fixing');
});
