/**
 * Small jobs (docs/design/run-facts/small-jobs.md; ADR small-jobs): one starts at once whatever is building, holds no
 * lane, and lands only on the user's Sign off, with a separate reviewer seen and its size measured from the diff.
 * Every test has a store of its own and, where a size matters, a real repository.
 */

import './no-open.mjs';
import { gitFixture } from '../../scripts/test/lib/git-fixture.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';

import { main as smallCli } from '../../scripts/small-size.mjs';
import { noteFact } from '../facts.mjs';
import { isBehind } from '../items.mjs';
import { startLanding } from '../landing.mjs';
import { lanesOf } from '../lanes.mjs';
import { recordAnswer } from '../record-answer.mjs';
import { callTool } from '../server.mjs';
import { KEEP_SMALL, SMALL, isNeverSmall } from '../small.mjs';
import { addPilotMessage, addReply, beginLanding, listItems, noteLanding, postItem, recordForTicket, registerRun, reopenItem, resolveItem, resumableRecordFor, setCoPilot, setSlices, settleLanding } from '../store.mjs';
import { queueView } from '../tickets.mjs';
import { tabFor, tabsOf } from '../tabs.mjs';
import { aTicket, deckOnAPort, postStored, tempDeck } from '../testUtils.mjs';
import { deckSnapshot } from '../store-snapshot.mjs';
import { renderStrips } from '../ui/render-rail.mjs';
import { readDeck as readsOf } from '../view/reads.mjs';
import { statusView } from '../view/status.mjs';
import { ticketsView } from '../view/tickets.mjs';

const REPO = path.resolve('D:/work/small');
const stateNow = (id) => listItems().find((item) => item.id === id).state;
const small = (id, more = {}) => callTool('deck_ticket', { id, action: 'small', sensitive: false, ...more });

test('a small job starts beside a build, and neither waits for nor holds a lane', (t) => {
  tempDeck(t);
  const building = aTicket('the big one', 'yellow', REPO);
  registerRun({ repo: REPO, pid: process.pid });
  setCoPilot(building.id, true);
  const job = aTicket('fix the label', 'red', REPO);
  callTool('deck_ticket', { id: job.id, action: 'take' });
  const next = aTicket('the next plan', 'red', REPO);

  const { text } = small(job.id).content[0];

  assert.match(text, /^Small [^:]+: small, up to 300 changed lines outside tests/);
  assert.equal(stateNow(job.id), 'small');
  const lanes = lanesOf(REPO);
  assert.equal(lanes.coPilot, `co-pilot: ${building.id}`, 'the build lane is the big one’s still');
  assert.equal(lanes.planning, `planning: empty → next ${next.id}`, 'the planning lane is free again');
  assert.equal(lanes.small, `small jobs: ${job.id}`);
  assert.equal(recordAnswer(new URLSearchParams({ repo: REPO }), deckSnapshot()).lanes.small, lanes.small, 'a new session is told');
  for (const action of ['take', 'park', 'co-pilot', 'need', 'pivot', 'recut']) {
    assert.throws(() => callTool('deck_ticket', { id: job.id, action }), /small/, `${action} is refused by name`);
  }
});

test('two at once, and a job waiting for its Sign off does not count', (t) => {
  tempDeck(t);
  const jobs = [1, 2, 3].map((n) => aTicket(`job ${n}`, 'red', REPO));
  const elsewhere = aTicket('another repository', 'red', path.resolve('D:/work/other'));
  assert.equal(SMALL.jobs, 2);
  small(jobs[0].id);
  small(jobs[1].id);
  assert.throws(() => small(jobs[2].id), new RegExp(`2 small jobs.*${jobs[0].id}, ${jobs[1].id}`));
  assert.equal(stateNow(jobs[2].id), 'red');
  small(elsewhere.id);

  callTool('deck_ticket', { id: jobs[0].id, action: 'full' });
  assert.equal(stateNow(jobs[0].id), 'red', 'one that outgrew small is planned like any other');
  small(jobs[2].id);
  assert.throws(() => callTool('deck_ticket', { id: elsewhere.id, action: 'full', author: 'qa' }), /pilot's/);
  assert.throws(() => callTool('deck_ticket', { id: jobs[0].id, action: 'full' }), /only a small job/);
});

test('protected work, a planned ticket and a waiting one are never small', (t) => {
  tempDeck(t);
  const job = aTicket('change the login', 'red', REPO);
  assert.throws(() => small(job.id, { sensitive: true }), /sign-in, permissions, secrets or data that cannot be recovered/);
  assert.throws(() => callTool('deck_ticket', { id: job.id, action: 'small' }), /sensitive: true or false/);
  const planned = aTicket('signed', 'yellow', REPO);
  assert.throws(() => small(planned.id), /yellow; only a red ticket/);
  const asked = aTicket('asked', 'red', REPO);
  postItem({ kind: 'question', title: 'Which?', body: 'a or b', repo: REPO, ticket: asked.id, blocking: true, options: ['a', 'b'], recommended: 'a' });
  assert.throws(() => small(asked.id), /open blocking question/);

  for (const name of [
    'src/auth/session.ts', 'app/LoginForm.tsx', 'lib/useAuth.js', 'db/migrations/004.sql', '.env.local', 'hooks/guard.js', '.claude/settings.json',
    'src/permissions.py', 'deck/deck-secret.js', 'web/sign-in.html', 'api/oauth2.go', 'certs/server.pem', '.github/workflows/gate.yml', 'src/api_token.rs', 'ops/backup.sh', 'lib/authenticate.ts', 'lib/authorize.js', 'src/apiKey.ts', 'src/session.ts', 'src/crypto.ts', 'db/schema.prisma',
  ]) assert.ok(isNeverSmall(name), name);
  for (const name of ['src/author.ts', 'docs/blogging.md', 'deck/ui/deck.css', 'src/design/tokens.css', 'src/hooks/useList.ts', 'README.md', 'src/catalogue.ts']) {
    assert.ok(!isNeverSmall(name), name);
  }
});

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const lines = (n) => Array.from({ length: n }, (_, i) => `line ${i}\n`).join('');

/** A checkout on `pilot` with its origin, and a branch per size: `feat/<name>` holding `files`. */
const repository = (t, branches) => gitFixture(t, `small-${Object.keys(branches).join('-')}`, (root) => {
  const main = path.join(root, 'main');
  fs.mkdirSync(main);
  execFileSync('git', ['init', '-q', '--bare', '-b', 'pilot', path.join(root, 'origin.git')]);
  git(main, 'init', '-q', '-b', 'pilot');
  git(main, 'remote', 'add', 'origin', path.join(root, 'origin.git'));
  fs.writeFileSync(path.join(main, 'app.js'), 'first\n');
  git(main, 'add', 'app.js');
  git(main, 'commit', '-q', '-m', 'first');
  const at = {};
  for (const [name, files] of Object.entries(branches)) {
    git(main, 'switch', '-q', '-c', `feat/${name}`, 'pilot');
    for (const [file, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(main, file)), { recursive: true });
      fs.writeFileSync(path.join(main, file), text);
      git(main, 'add', file);
    }
    git(main, 'commit', '-q', '-m', name);
    at[name] = git(main, 'rev-parse', 'HEAD');
  }
  git(main, 'switch', '-q', 'pilot');
  git(main, 'push', '-q', '--all', 'origin');
  return { main, at };
});

const BODY = `Straight answer: yes.
Better: the label reads right.
Worse or costlier: nothing.
How sure: sure; I ran it.
My read: sign it.

| Spec line | Result | Evidence |
| --- | --- | --- |
| the label | pass | seen in the browser |

Security: not triggered
Review: approve, typescript-reviewer`;

/** A small job in `main` with its record and, unless `reviewer` is false, a builder and a reviewer the tools saw end. */
async function aJob(main, slug, { reviewer = true } = {}) {
  const run = registerRun({ repo: main, pid: process.pid });
  const job = aTicket(`job ${slug}`, 'red', main);
  small(job.id);
  setSlices(run.id, [{ slice: 'S1 the job', state: 'implementing', branch: `feat/${slug}` }], slug, { slug, ticket: job.id, branch: `feat/${slug}`, base: 'pilot' });
  const at = { cwd: main };
  await noteFact({ ...at, kind: 'spawned', agentId: `b-${slug}`, agentType: 'pilot:pilot-implementer', ticket: job.id });
  if (reviewer) {
    await noteFact({ ...at, kind: 'spawned', agentId: `r-${slug}`, agentType: 'pilot:typescript-reviewer', by: `b-${slug}` });
    await noteFact({ ...at, kind: 'stopped', agentId: `r-${slug}`, agentType: 'pilot:typescript-reviewer' });
  }
  return job;
}

const gate2 = (main, job, slug, sha, more = {}) =>
  callTool('deck_post', { kind: 'gate2', title: 'Gate 2', body: BODY, repo: main, ticket: job.id, pr: `feat/${slug}`, sha, ...more });

test('a small job reaches the Sign off with its proof and a reviewer, and stays outside the lanes', async (t) => {
  tempDeck(t);
  const { main, at } = repository(t, { label: { 'app.js': lines(200), 'test/app.test.js': lines(900) } });
  const alone = await aJob(main, 'label', { reviewer: false });
  assert.throws(() => gate2(main, alone, 'label', at.label), /no separate reviewer has finished/);

  await noteFact({ cwd: main, kind: 'spawned', agentId: 'r1', agentType: 'pilot:typescript-reviewer', by: 'b-label' });
  assert.throws(() => gate2(main, alone, 'label', at.label), /no separate reviewer has finished/, 'one still reading has not');
  await noteFact({ cwd: main, kind: 'stopped', agentId: 'r1', agentType: 'pilot:typescript-reviewer' });
  assert.throws(() => gate2(main, alone, 'label', at.label, { body: 'Walk it.' }), /plain answer.*checks table.*Security:.*Review:/s, 'every gap at once');

  gate2(main, alone, 'label', at.label);
  assert.equal(stateNow(alone.id), 'small', 'its Sign off takes no concluding lane either');
  assert.equal(lanesOf(main).concluding, 'concluding: empty');
  const third = aTicket('one more', 'red', main);
  small(third.id);
  small(aTicket('and one more', 'red', main).id);
});

test('a job that outgrew small says so and asks', async (t) => {
  tempDeck(t);
  const { main, at } = repository(t, { grown: { 'app.js': lines(400) }, guarded: { 'src/login.js': lines(3) } });
  const job = await aJob(main, 'grown');
  assert.throws(() => gate2(main, job, 'grown', at.grown), /401 of 300 changed lines outside tests.*ask the user/s);

  const asked = postItem({ kind: 'question', title: 'Keep it small?', body: 'It grew.\nSize: 401 lines', repo: main, ticket: job.id, options: [KEEP_SMALL, 'Make it a full job'], recommended: 'Make it a full job' });
  addPilotMessage(asked.id, KEEP_SMALL, 'pilot');
  assert.throws(() => gate2(main, job, 'grown', at.grown), /401 of 300/, 'only the user keeps it small');
  addReply(asked.id, KEEP_SMALL);
  callTool('deck_resolve', { id: asked.id, resolution: 'The user keeps it small.' });
  gate2(main, job, 'grown', at.grown);

  const guarded = await aJob(main, 'guarded');
  assert.throws(() => gate2(main, guarded, 'guarded', at.guarded), /src\/login\.js.*never small.*deck_ticket full/s);
});

test('pilot small measures the branch in one line', async (t) => {
  const url = await deckOnAPort(t);
  const { main, at } = repository(t, { fits: { 'app.js': lines(20), 'test/app.test.js': lines(50), 'logo.png': '\0\x01' }, over: { 'app.js': lines(400) }, key: { '.env': 'A=1\n' } });
  const said = async (branch, slug) => {
    git(main, 'switch', '-q', branch);
    const job = slug && (await aJob(main, slug));
    const out = [];
    const code = await smallCli(job ? ['--ticket', job.id] : ['--ticket', 'itm_000000000000'], { cwd: main, url, say: (text) => out.push(text), complain: (text) => out.push(text) });
    if (job) callTool('deck_ticket', { id: job.id, action: 'full' });
    return [code, out.join('')];
  };
  assert.deepEqual(await said('feat/fits', 'fits'), [0, `small: 21 of 300 changed lines outside tests, 50 in tests, 1 binary file not counted, at ${at.fits.slice(0, 7)}\n`]);
  assert.deepEqual(await said('feat/over', 'over'), [3, `NOT small: 401 of 300 changed lines outside tests, 0 in tests, at ${at.over.slice(0, 7)}; ask the user: ${KEEP_SMALL}, or a full job\n`]);
  const [code, line] = await said('feat/key', 'key');
  assert.equal(code, 3);
  assert.match(line, /^NOT small: \.env is never small/);
  assert.equal((await said('pilot'))[0], 1);
  assert.equal(await smallCli([], { complain: () => {} }), 2);
});

test("a small job's agents are its own, never the build's", async (t) => {
  tempDeck(t);
  const run = registerRun({ repo: REPO, pid: process.pid });
  const building = aTicket('the big one', 'yellow', REPO);
  setCoPilot(building.id, true);
  setSlices(run.id, [{ slice: 'S1 big', state: 'implementing' }], 'big', { slug: 'big', ticket: building.id });
  const job = aTicket('the label', 'red', REPO);
  small(job.id);
  setSlices(run.id, [{ slice: 'S1 label', state: 'implementing' }], 'label', { slug: 'label', ticket: job.id });
  const agentsOf = (ticket) => (recordForTicket(REPO, ticket.id).record.agents ?? []).map((row) => row.id);
  const spawn = (agentId, more) => noteFact({ cwd: REPO, kind: 'spawned', agentId, agentType: 'pilot:pilot-implementer', ...more });

  await spawn('s1', { ticket: job.id, part: 'S1' });
  await noteFact({ cwd: REPO, kind: 'spawned', agentId: 's2', agentType: 'pilot:typescript-reviewer', by: 's1' });
  await spawn('co', { by: 'the-co-pilot' });
  assert.equal(await spawn('who'), false, 'one that names no job is not guessed at');
  assert.deepEqual([agentsOf(job), agentsOf(building)], [['s1', 's2'], ['co']]);
});

test('both decks show which jobs are small and what each is doing', async (t) => {
  tempDeck(t);
  const run = registerRun({ repo: REPO, pid: process.pid });
  const job = aTicket('fix the <label>', 'red', REPO);
  small(job.id);
  setSlices(run.id, [{ slice: 'S1 label', state: 'implementing' }], 'label', { slug: 'label', ticket: job.id });
  await noteFact({ cwd: REPO, kind: 'spawned', agentId: 's1', agentType: 'pilot:pilot-implementer', ticket: job.id, part: 'S1' });
  const planning = aTicket('a plan', 'red', REPO);
  callTool('deck_ticket', { id: planning.id, action: 'take' });

  const reads = readsOf();
  const status = statusView(reads, { run: REPO, ticket: job.id });
  assert.deepEqual(status.tickets.map(({ id, lane }) => [id, lane]), [[planning.id, 'planning'], [job.id, 'small job']]);
  assert.match(status.facts.join('\n'), /implementer S1: started now/);
  const group = ticketsView(reads, { run: REPO }).groups.at(-1);
  assert.deepEqual([group.colour, group.label, group.rows.map(({ id, state, switch: swap }) => [id, state, swap])], ['small', 'Small jobs', [[job.id, 'small job', null]]]);

  const tab = tabFor(tabsOf(reads.runs, reads.items, reads.agents, reads.added, reads.lanes), REPO);
  const html = renderStrips(tab, [tab], reads.items, { ticket: job.id });
  assert.match(html, /small job · fix the &lt;label&gt;/);
  assert.match(html, /Small jobs/);
  assert.match(html, /no plan, up to 300 lines/);
  callTool('deck_ticket', { id: job.id, action: 'full' });
  assert.equal(ticketsView(readsOf(), { run: REPO }).groups.length, 3, 'no small job, no empty heading');
});

test('the size is the whole branch, whatever base or commit the agent names', async (t) => {
  tempDeck(t);
  const { main, at } = repository(t, { whole: { 'app.js': lines(400) }, hidden: { 'src/login.js': lines(3) }, blob: { 'data.txt': 'a\0b' } });
  const base = git(main, 'rev-parse', 'pilot');
  const job = await aJob(main, 'whole');
  assert.throws(() => gate2(main, job, 'whole', base), /is not the tip of feat\/whole/);
  callTool('deck_ticket', { id: job.id, action: 'full' });

  const hidden = await aJob(main, 'hidden');
  setSlices(registerRun({ repo: main, pid: process.pid }).id, [], 'hidden', { slug: 'hidden', ticket: hidden.id, base: 'feat/hidden' });
  assert.throws(() => gate2(main, hidden, 'hidden', at.hidden), /src\/login\.js.*never small/);
  callTool('deck_ticket', { id: hidden.id, action: 'full' });

  const blob = await aJob(main, 'blob');
  assert.throws(() => gate2(main, blob, 'blob', at.blob), /data\.txt.*git reads as binary/, 'lines nobody can count are not none');
});

test('a reviewer is one the tools saw, not a row somebody typed', async (t) => {
  tempDeck(t);
  const { main, at } = repository(t, { typed: { 'app.js': lines(5) } });
  const job = await aJob(main, 'typed', { reviewer: false });
  const now = new Date().toISOString();
  setSlices(registerRun({ repo: main, pid: process.pid }).id, [], 'typed', { slug: 'typed', ticket: job.id, agents: [{ agent: 'typescript-reviewer', start: now, end: now }] });
  assert.throws(() => gate2(main, job, 'typed', at.typed), /no separate reviewer has finished/);
});

const openGate2 = (job) => listItems().find((item) => item.kind === 'gate2' && item.ticket === job.id && item.resolvedAt === undefined);

/** One more commit on `feat/<slug>`, pushed. */
function rework(main, slug, text) {
  git(main, 'switch', '-q', `feat/${slug}`);
  fs.writeFileSync(path.join(main, 'app.js'), text);
  git(main, 'commit', '-q', '-am', 'rework');
  git(main, 'push', '-q', 'origin', `feat/${slug}`);
  const sha = git(main, 'rev-parse', 'HEAD');
  git(main, 'switch', '-q', 'pilot');
  return sha;
}

test('after a Not yet the job is under way again, and its new gate2 replaces the old one', async (t) => {
  tempDeck(t);
  const { main, at } = repository(t, { again: { 'app.js': lines(5) } });
  const job = await aJob(main, 'again');
  gate2(main, job, 'again', at.again);
  const first = openGate2(job);
  addReply(first.id, 'Not yet');
  small(aTicket('two', 'red', main).id);
  assert.throws(() => small(aTicket('three', 'red', main).id), /2 small jobs/, 'the reworked one counts');

  const sha = rework(main, 'again', lines(9));
  assert.throws(() => gate2(main, job, 'again', sha), /no separate reviewer has finished/, 'the first review read another commit');
  await noteFact({ cwd: main, kind: 'spawned', agentId: 'r2', agentType: 'pilot:typescript-reviewer', by: 'b-again' });
  await noteFact({ cwd: main, kind: 'stopped', agentId: 'r2', agentType: 'pilot:typescript-reviewer' });
  gate2(main, job, 'again', sha);
  const second = openGate2(job);
  assert.equal(second.sha, sha);
  assert.equal(listItems().find((item) => item.id === first.id).resolution, `superseded by ${second.id}`);
  assert.throws(() => reopenItem(first.id), /superseded/, 'the old one is never pressed again');
  addReply(second.id, 'Sign off');
  assert.throws(() => gate2(main, job, 'again', sha), /already has an open gate2/, 'a signed one stands');
});

test('a landing takes only the commit that was signed', async (t) => {
  tempDeck(t);
  const { main, at } = repository(t, { signed: { 'app.js': lines(5) } });
  const job = await aJob(main, 'signed');
  setSlices(registerRun({ repo: main, pid: process.pid }).id, [], 'signed', { slug: 'signed', ticket: job.id, worktree: main });
  gate2(main, job, 'signed', at.signed);
  const gate = openGate2(job);
  addReply(gate.id, 'Sign off');
  const calls = [];
  const spawn = (command, args) => {
    calls.push(args);
    return Object.assign(new EventEmitter(), { pid: 9001, kill: () => true });
  };
  startLanding(gate.id, { spawn, env: {}, clock: { setTimeout: () => 0, clearTimeout: () => {} } });
  assert.deepEqual(calls[0]?.slice(1), ['land', '--signed', at.signed]);
});

test('a landed job is over: it holds no place, no session takes it up, and reopened it is planned', async (t) => {
  tempDeck(t);
  const { main, at } = repository(t, { done: { 'app.js': lines(5) } });
  const job = await aJob(main, 'done');
  gate2(main, job, 'done', at.done);
  const gate = openGate2(job);
  addReply(gate.id, 'Sign off');
  assert.equal(lanesOf(main).small, undefined, 'signed, it is the lander’s');
  beginLanding(gate.id, { worktree: main });
  settleLanding(gate.id, { ok: true, line: 'landed feat/done on pilot at abcdef1', sha: 'abcdef1' });
  noteLanding(main, job.id, { ok: true, line: 'landed feat/done on pilot at abcdef1' });
  assert.equal(recordForTicket(main, job.id).record.slices[0].state, 'merged', 'no part of it still reads as under way');
  resolveItem(gate.id, 'landed');
  small(aTicket('two', 'red', main).id);
  small(aTicket('three', 'red', main).id);
  assert.doesNotMatch(lanesOf(main).small, new RegExp(job.id));
  assert.throws(() => small(aTicket('four', 'red', main).id), /2 small jobs/);

  callTool('deck_post', { kind: 'report', title: 'Closed', body: 'It landed.', repo: main, ticket: job.id, author: 'lander' });
  assert.equal(stateNow(job.id), 'closed');
  reopenItem(job.id);
  assert.equal(stateNow(job.id), 'red');
  const [other] = listItems().filter((item) => item.kind === 'ticket' && item.state === 'small');
  callTool('deck_ticket', { id: other.id, action: 'full' });
  small(job.id);
  assert.match(lanesOf(main).small, new RegExp(job.id), 'its old Sign off says nothing of the new work');
  assert.throws(() => small(aTicket('five', 'red', main).id), /2 small jobs/);
});

test("the main run keeps its agents and its record beside a small job", async (t) => {
  tempDeck(t);
  const run = registerRun({ repo: REPO, pid: process.pid });
  const building = aTicket('the big one', 'yellow', REPO);
  setCoPilot(building.id, true);
  setSlices(run.id, [{ slice: 'S1 big', state: 'implementing' }], 'big', { slug: 'big', ticket: building.id });
  const planning = aTicket('a plan', 'red', REPO);
  callTool('deck_ticket', { id: planning.id, action: 'take' });
  setSlices(run.id, [], 'plan', { slug: 'plan', ticket: planning.id });
  const job = aTicket('the label', 'red', REPO);
  small(job.id);
  setSlices(run.id, [{ slice: 'S1 label', state: 'implementing' }], 'label', { slug: 'label', ticket: job.id });

  await noteFact({ cwd: REPO, kind: 'spawned', agentId: 'co', agentType: 'pilot:pilot-co-pilot' });
  assert.deepEqual((recordForTicket(REPO, building.id).record.agents ?? []).map((row) => row.id), ['co'], 'a small job has no co-pilot, so this one is the build’s');
  assert.equal(resumableRecordFor(REPO)?.slug, 'plan', 'a restarted session is handed the plan it was making');
});

test('a ticket whose Gate 1 is open is signed or dismissed before it is small', (t) => {
  tempDeck(t);
  const job = aTicket('half planned', 'red', REPO);
  const gate1 = postStored({ kind: 'gate1', title: 'Gate 1', body: 'x', repo: REPO, ticket: job.id });
  assert.throws(() => small(job.id), new RegExp(`gate1 ${gate1.id} is open`));
});

test('every open ticket is listed, a small one too, and its threads are not folded away', (t) => {
  tempDeck(t);
  const [one, two] = [aTicket('one', 'red', REPO), aTicket('two', 'red', REPO)];
  small(one.id);
  small(two.id);
  const { open } = queueView(listItems(), REPO, [], { open: true });
  assert.deepEqual(open.map(({ id, state }) => [id, state]), [[one.id, 'small'], [two.id, 'small']]);
  assert.equal(isBehind({ kind: 'question', ticket: two.id }, listItems()), false);
});
