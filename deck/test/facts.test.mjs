/**
 * run-facts S1 (spec 1, 2, 4, 5, 6): the deck writes down what the tools saw, and `pilot state` reads it back.
 * Every test has a store of its own and, where a push matters, a real repository with a bare remote.
 */

import './no-open.mjs';
import { gitFixture } from '../../scripts/test/lib/git-fixture.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { noteFact } from '../facts.mjs';
import { agentFact, agentTimes } from '../run-times.mjs';
import { runState } from '../run-state.mjs';
import { state } from '../state-command.mjs';
import { callTool } from '../server.mjs';
import { mergeSliceTable } from '../status.mjs';
import { recordsFor, registerRun, setCoPilot, setSlices } from '../store.mjs';
import { deckOnAPort, postStored, shapedTicketBody, tempDeck } from '../testUtils.mjs';

const REPO = path.resolve('D:/work/run-facts');
const BUILDER = 'pilot:pilot-implementer';
const REVIEWER = 'pilot:typescript-reviewer';
const at = (minutes) => new Date(Date.UTC(2026, 11, 26, 10, minutes)).toISOString();
const ms = (minutes) => Date.parse(at(minutes));

/** A yellow ticket of `repo` its live co-pilot holds, with a record of two parts, S2 after S1. */
function held(repo, extra = {}) {
  const run = registerRun({ repo, pid: process.pid });
  const ticket = postStored({ kind: 'ticket', title: 'Kettle', body: shapedTicketBody(), repo, sliceCount: 2, state: 'yellow' });
  setCoPilot(ticket.id, true);
  const slices = [{ slice: 'S1 boil', state: 'implementing' }, { slice: 'S2 pour', state: 'planned', after: ['S1'] }];
  setSlices(run.id, slices, 'Kettle', { slug: 'kettle', ticket: ticket.id, ...extra });
  return { run, ticket, record: () => recordsFor(repo)[0] };
}

const spawned = (agentId, agentType = BUILDER, more = {}) => ({ cwd: REPO, kind: 'spawned', agentId, agentType, ...more });
const stopped = (agentId, agentType = BUILDER) => ({ cwd: REPO, kind: 'stopped', agentId, agentType });

test('a spawn and a stop make one row, and a dead agent keeps its row open', async (t) => {
  tempDeck(t);
  const { record } = held(REPO);

  assert.equal(await noteFact(spawned('a1', BUILDER, { part: 'S1' })), true);
  assert.equal(await noteFact(spawned('a2', REVIEWER, { by: 'a1' })), true);
  assert.equal(await noteFact(stopped('a1')), true);

  const [first, second, ...rest] = record().agents;
  assert.deepEqual(rest, []);
  assert.deepEqual([first.id, first.agent, first.slice], ['a1', 'implementer', 'S1']);
  assert.ok(first.start <= first.end);
  assert.deepEqual([second.id, second.slice, second.end], ['a2', 'S1', undefined], "its parent's part, and no stop anybody recorded");

  const before = first.end;
  await new Promise((resolve) => setTimeout(resolve, 5));
  await noteFact(stopped('a1'));
  assert.equal(record().agents.length, 2);
  assert.ok(record().agents[0].end > before, 'a messaged agent that stops again moves its stop');
});

test('a planning agent, an agent of another repository and a malformed fact change nothing', async (t) => {
  tempDeck(t);
  const { record } = held(REPO);
  const before = JSON.stringify(record());

  assert.equal(await noteFact(spawned('a1', 'pilot:pilot-architect')), false);
  assert.equal(await noteFact(stopped('a1', 'Explore')), false);
  assert.equal(await noteFact({ ...spawned('a1'), cwd: path.resolve('D:/work/elsewhere') }), false);
  assert.equal(await noteFact(stopped('never-spawned')), false, 'a stop alone is no run');
  for (const bad of [null, {}, spawned(''), spawned('a b'), { ...spawned('a1'), cwd: 7 }, { ...spawned('a1'), kind: 'guessed' }]) {
    await assert.rejects(noteFact(bad), /fact/);
  }
  assert.equal(JSON.stringify(record()), before);
});

test('two facts at once both land', async (t) => {
  tempDeck(t);
  const { record } = held(REPO);

  await Promise.all([noteFact(spawned('a1', BUILDER, { part: 'S1' })), noteFact(spawned('a2', BUILDER, { part: 'S2' }))]);

  assert.deepEqual(record().agents.map((row) => row.id).sort(), ['a1', 'a2']);
});

/** A main checkout with a bare `origin` beside it. */
const repository = (t) => gitFixture(t, 'facts', (root) => {
  const main = path.join(root, 'main');
  fs.mkdirSync(main);
  const git = (...args) => execFileSync('git', args, { cwd: main, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  execFileSync('git', ['init', '-q', '--bare', path.join(root, 'origin.git')]);
  git('init', '-q', '-b', 'main');
  git('remote', 'add', 'origin', path.join(root, 'origin.git'));
  git('commit', '-q', '--allow-empty', '-m', 'first');
  return { main };
});

test('a quiet push moves the part', async (t) => {
  tempDeck(t);
  const { main } = repository(t);
  const git = (...args) => execFileSync('git', args, { cwd: main, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const { record, run } = held(main, { worktree: main, artefact: 'docs/design/kettle/architecture.md' });
  const pushed = { cwd: main, kind: 'pushed', agentType: BUILDER };
  const part = () => record().slices[0];

  assert.equal(await noteFact(pushed), false, 'no branch of the run is on a remote yet');
  git('switch', '-q', '-c', 'slice/kettle-s1');
  git('commit', '-q', '--allow-empty', '-m', 'boil');
  git('push', '-q', 'origin', 'slice/kettle-s1');
  assert.equal(await noteFact(pushed), true);
  const tip = git('rev-parse', 'HEAD');
  assert.equal(part().state, `pushed ${tip.slice(0, 7)}`);
  assert.equal(part().branch, 'slice/kettle-s1');
  assert.ok(part().at);
  assert.equal(record().slices[1].state, 'planned');
  const mirror = JSON.parse(fs.readFileSync(path.join(main, 'docs', 'design', 'kettle', 'run.json'), 'utf8'));
  assert.equal(mirror.slices[0].branch, 'slice/kettle-s1', 'the branch reaches run.json, which pilot integrate reads');

  assert.equal(await noteFact(pushed), false, 'the tip has not moved');
  setSlices(run.id, [{ slice: 'S1 boil', state: 'fixing the lid' }], undefined, { slug: 'kettle' });
  assert.equal(await noteFact(pushed), false);
  assert.equal(part().state, 'fixing the lid', 'a typed state stands until git holds a newer commit');
  git('commit', '-q', '--allow-empty', '-m', 'lid');
  git('push', '-q', 'origin', 'slice/kettle-s1');
  await noteFact(spawned('a1', BUILDER, {}));
  await noteFact({ cwd: main, kind: 'spawned', agentId: 'a1', agentType: BUILDER, part: 'S1' });
  assert.equal(await noteFact({ cwd: main, kind: 'stopped', agentId: 'a1', agentType: BUILDER }), true);
  assert.equal(part().state, `pushed ${git('rev-parse', '--short=7', 'HEAD')}`, 'a missed push is seen at the next stop');

  setSlices(run.id, [{ slice: 'S1 boil', state: 'integrated 1234567' }], undefined, { slug: 'kettle' });
  git('commit', '-q', '--allow-empty', '-m', 'late');
  git('push', '-q', 'origin', 'slice/kettle-s1');
  assert.equal(await noteFact(pushed), false);
  assert.equal(part().state, 'integrated 1234567', 'a part never moves backwards');
});

test('a typed row and a tool row are one', () => {
  const tool = agentFact({ slug: 'x' }, { id: 'a1', agent: 'implementer', slice: 'S1', start: at(0) });
  const both = agentTimes(tool, [{ agent: 'pilot-implementer', slice: 'S1', start: at(1) }]);
  assert.deepEqual(both.agents, tool.agents, "the tool's times stand");

  const done = agentFact(both, { id: 'a1', end: at(10) });
  assert.deepEqual(agentTimes(done, [{ agent: 'implementer', slice: 'S1', start: at(5) }]).agents, done.agents, 'a start typed after a fast agent stopped joins its run');
  assert.deepEqual(agentTimes(done, [{ agent: 'implementer', slice: 'S1', start: at(0), end: at(12) }]).agents, done.agents);
  assert.equal(agentTimes(done, [{ agent: 'implementer', slice: 'S1', start: at(40) }]).agents.length, 2, 'a later start is another run');

  const typed = agentTimes({ slug: 'x' }, [{ agent: 'implementer', slice: 'S1', start: at(0) }]);
  assert.deepEqual(agentFact(typed, { id: 'a1', agent: 'implementer', slice: 'S1', start: at(1) }).agents, [{ agent: 'implementer', slice: 'S1', start: at(1), id: 'a1' }], 'typed first, then seen');

  const partless = agentFact({ slug: 'x' }, { id: 'a1', agent: 'typescript-reviewer', start: at(0) });
  assert.deepEqual(agentTimes(partless, [{ agent: 'typescript-reviewer', slice: 'S2', start: at(0) }]).agents, [{ agent: 'typescript-reviewer', slice: 'S2', start: at(0), id: 'a1' }], 'the typed part fills the one the spawn did not name');

  const again = agentFact(done, { id: 'a2', agent: 'implementer', slice: 'S1', start: at(20) });
  const late = agentTimes(again, [{ agent: 'implementer', slice: 'S1', end: at(11) }]);
  assert.deepEqual(late.agents, again.agents, "the first run's end, typed late, does not close the second");
  assert.equal(agentTimes(again, [{ agent: 'implementer', slice: 'S1', end: at(30) }]).agents[1].end, at(30), 'an end no tool saw may be typed');
});

test('a row says when its state changed, and a caller cannot', () => {
  const first = mergeSliceTable([], [{ slice: 'S1', state: 'planned', at: 'forged', sha: 'forged' }], at(0));
  assert.deepEqual(first, [{ slice: 'S1', state: 'planned', at: at(0) }]);
  const same = mergeSliceTable(first, [{ slice: 'S1', state: 'planned', branch: 'slice/x-s1' }], at(5));
  assert.equal(same[0].at, at(0), 'the state is the same one');
  assert.equal(mergeSliceTable(same, [{ slice: 'S1', state: 'implementing' }], at(6))[0].at, at(6));
  const old = [{ slice: 'S1', state: 'planned' }, { slice: 'S2', state: 'planned' }];
  assert.deepEqual(mergeSliceTable(old, [{ slice: 'S2', state: 'doing' }], at(7))[0], old[0], 'an old row gains no time it never had');
});

test('an old record reads', () => {
  const old = { slug: 'x', slices: [{ slice: 'S1', state: 'integrated' }, { slice: 'S2', state: 'planned', after: 'S1' }, { slice: 'S3', state: 'planned', after: 'S8' }] };
  const read = runState(old, { now: ms(0) });
  assert.deepEqual(read.parts.map(({ slice, state: said, at: when }) => [slice, said, when]), [['S1', 'integrated', undefined], ['S2', 'planned', undefined], ['S3', 'planned', undefined]]);
  assert.deepEqual([read.agents, read.note, read.red], [[], undefined, undefined]);
  assert.deepEqual(runState({ slug: 'bare' }).parts, []);
});

test('a waiting part says why', () => {
  const slices = [
    { slice: 'S1 one', state: 'integrated abc' },
    { slice: 'S2 two', state: 'implementing' },
    { slice: 'S3 three', state: 'planned', after: ['S1', 'S2'] },
    { slice: 'S4 four', state: 'planned', after: ['S1'] },
    { slice: 'S5 five', state: 'planned', after: ['S2', 'S3'] },
  ];
  const waits = runState({ slices }).parts.map((part) => part.waits);
  assert.deepEqual(waits, [undefined, undefined, 'S2 (implementing)', undefined, 'S2 (implementing), S3 (planned)']);
});

test('an agent is live until its stop, and again once heard after it', () => {
  const record = { agents: [
    { agent: 'implementer', id: 'a1', start: at(0) },
    { agent: 'qa', id: 'a2', start: at(0), end: at(5) },
    { agent: 'qa', id: 'a3', start: at(0), end: at(5) },
  ] };
  const heard = { a1: at(3), a2: at(4), a3: at(9) };
  const { agents } = runState(record, { now: ms(20), heardAt: (id) => heard[id] });
  assert.deepEqual(agents.map(({ live, heard: when }) => [live, when]), [[true, at(3)], [false, at(4)], [true, at(9)]]);
});

test('the last red check is the newest one no later green cleared', () => {
  const run = (branch, exit, minute, where = 'implementer') => ({ branch, exit, at: at(minute), where });
  assert.deepEqual(runState({ tests: [run('slice/x-s1', 1, 1), run('slice/x-s2', 1, 2, 'ci')] }).red, { where: 'ci', branch: 'slice/x-s2', at: at(2) });
  assert.equal(runState({ tests: [run('slice/x-s1', 1, 1), run('slice/x-s1', 0, 2)] }).red, undefined);
  const slices = [{ slice: 'S1', state: 'integrated abc', branch: 'slice/x-s1' }];
  assert.equal(runState({ slices, tests: [run('slice/x-s1', 1, 1)] }).red, undefined, 'a built part has no red check left');
});

test('the note is kept with its time, and the same words keep it', (t) => {
  tempDeck(t);
  const { run, record } = held(REPO);
  const say = (note) => setSlices(run.id, [], undefined, { slug: 'kettle', note });
  say('S2 waits on the lid');
  const first = record().note;
  assert.equal(first.text, 'S2 waits on the lid');
  say('S2 waits on the lid');
  assert.deepEqual(record().note, first);
  assert.throws(() => say('x'.repeat(401)), /400/);
  assert.throws(() => setSlices(run.id, [], undefined, { note: 'no slug' }), /slug/);
});

test('pilot state prints the job, and says in one line why it cannot', async (t) => {
  const base = await deckOnAPort(t);
  const { ticket, run } = held(REPO, { note: 'the lid first' });
  await noteFact(spawned('a1', BUILDER, { part: 'S1' }));
  await noteFact(spawned('a2', REVIEWER, { by: 'a1' }));
  await noteFact(stopped('a2', REVIEWER));
  setSlices(run.id, [{ slice: 'S3 cups', state: 'planned', worktree: path.join(REPO, 'cups') }, { slice: 'S0 tap', state: 'integrated abc1234', branch: 'slice/kettle-s0' }], undefined, { slug: 'kettle' });
  const bare = postStored({ kind: 'ticket', title: 'Bare', body: shapedTicketBody(), repo: REPO, state: 'red' });
  const cli = async (argv, url = base) => {
    const [out, err] = [[], []];
    const code = await state(argv, { cwd: REPO, url, say: (line) => out.push(line), complain: (line) => err.push(line) });
    return { code, out: out.join(''), err: err.join('') };
  };

  const { code, out, err } = await cli(['--ticket', ticket.id]);
  assert.deepEqual([code, err], [0, '']);
  assert.match(out, /note \(now\): the lid first/);
  assert.match(out, /S1 boil: implementing, now/);
  assert.match(out, /S2 pour: planned, now; waits for S1 \(implementing\)/);
  assert.match(out, /S0 tap: integrated abc1234, now; branch slice\/kettle-s0/);
  assert.match(out, /S3 cups: planned, now; worktree .*cups/);
  assert.match(out, /can start now: S3/);
  assert.match(out, /implementer S1: started now, not heard yet, no stop recorded/);
  assert.match(out, /typescript-reviewer S1: started now, stopped now/);

  for (const [argv, url, exit] of [[['--ticket', bare.id], base, 1], [['--ticket', ticket.id], 'http://127.0.0.1:9', 1], [[], base, 2]]) {
    const refused = await cli(argv, url);
    assert.deepEqual([refused.code, refused.out, refused.err.split('\n').length], [exit, '', 2], refused.err);
  }
});

test('a fact comes in by its route and a page is told', async (t) => {
  const base = await deckOnAPort(t);
  const { record } = held(REPO);
  const post = (body) => fetch(`${base}/api/fact`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

  assert.deepEqual(await (await post(spawned('a1'))).json(), { ok: true, recorded: true });
  assert.deepEqual(await (await post(spawned('a2', 'pilot:pilot-architect'))).json(), { ok: true, recorded: false });
  assert.equal((await post({ kind: 'spawned' })).status, 400);
  assert.equal(record().agents.length, 1);
  callTool('deck_status', { run: registerRun({ repo: REPO, pid: process.pid }).id, slug: 'kettle', slices: [], agents: [{ agent: 'implementer', start: new Date().toISOString() }] });
  assert.equal(record().agents.length, 1, 'the co-pilot typing the same agent adds no row');
});
