/**
 * deck-never-blocks S3 (spec 1, 2; E8, E9, E12; L10, L11): a gate's or closing report's git reads run off the main
 * thread before the post, and `callTool` takes them, refusing one whose ticket moved meanwhile. Real repositories,
 * local git only; every test takes its own store.
 */

import './no-open.mjs';
import { GIT_SLOW_MS, gitFixture } from '../../scripts/test/lib/git-fixture.mjs';
import { seed } from '../../scripts/test/lib/seed.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { closeLanded } from '../closing-report.mjs';
import { gateAsk, gateReads } from '../gate-reads.mjs';
import { KIND_GATE1, KIND_GATE2, KIND_QUESTION, KIND_REPORT, KIND_TICKET, SIGN_OFF } from '../items.mjs';
import { holdLanding } from '../land-child.mjs';
import { callTool } from '../server-tools.mjs';
import { DeckRefusal, addReply, beginLanding, listItems, postItem, recordVerdicts, registerRun, setSlices, settleLanding } from '../store.mjs';
import { replanTicket } from '../store-tickets.mjs';
import { postStored, shapedTicketBody, takeLive, tempDeck, withTicket } from '../testUtils.mjs';
import { plan } from './lib/plan-fixture.mjs';

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const ARTEFACT = 'docs/design/x/architecture.md';
const PACKAGE = `${JSON.stringify({ name: 'x', private: true, scripts: { test: 'node -e 0' } })}\n`;
const ASSUMED = plan('## 6. Assumed decisions\n\n- **A1 One.** x\n\n## 7. Out of scope\n\n- none\n');
const JUDGED = ASSUMED.replace('- **A1 One.** x', '- **A1 One.** x\n  Verdict: stands');

/** A clone of an origin whose `pilot` moved on once: `design` is a plan on its tip, and each other branch fails one check. */
function scratch(t) {
  return gitFixture(t, 'gate-reads:scratch', (root) => {
    const { origin, sha } = seed(root, [
      { branch: 'main', files: { 'package.json': PACKAGE, 'shared.txt': 'base\n' }, message: 'base' },
      { branch: 'design/stray', from: 'main', files: { [ARTEFACT]: plan() }, message: 'a plan off pilot' },
      { branch: 'pilot', from: 'main', files: { 'shared.txt': 'pilot\n' }, message: 'pilot moves' },
      { branch: 'design/x', from: 'pilot', files: { [ARTEFACT]: plan() }, message: 'a plan' },
      { branch: 'design/open', from: 'pilot', files: { [ARTEFACT]: ASSUMED }, message: 'no verdict' },
      { branch: 'design/judged', from: 'pilot', files: { [ARTEFACT]: JUDGED }, message: 'a verdict' },
      { branch: 'feat/conflict', from: 'main', files: { 'shared.txt': 'feat\n' }, message: 'a conflict' },
      { branch: 'feat/ci', from: 'pilot', files: { '.github/workflows/gate.yml': 'on: pull_request\n' }, message: 'ci' },
      { branch: 'feat/x', from: 'pilot', files: { 'x.txt': 'x\n' }, message: 'a feature' },
    ]);
    const work = path.join(root, 'work');
    git(root, 'clone', '-q', origin, work);
    const designs = Object.keys(sha).filter((branch) => branch.startsWith('design/'));
    execFileSync('git', ['update-ref', '--stdin'], { cwd: work, input: designs.map((branch) => `create refs/heads/${branch} ${sha[branch]}\n`).join(''), stdio: 'pipe' });
    return { work, at: sha };
  });
}

/** A gate1's arguments for `branch`, its red ticket live. */
function gate1(repo, at, branch, body = 'The design.') {
  const evidence = withTicket({ artefact: ARTEFACT, sha: at[branch], locked: 1, slices: '| S1 |' }, repo);
  return { kind: KIND_GATE1, title: 'Gate 1', body: `${body}\nBase: pilot\nExpected size: 100 changed lines in 1 layer`, repo, ...evidence, branch };
}

/** A gate2's arguments for `branch`, its yellow ticket live, `ticket` its other fields. */
function gate2(repo, at, branch, ticket = {}) {
  const { id } = postStored({ kind: KIND_TICKET, title: 'Pear', body: shapedTicketBody(), repo, state: 'yellow', ...ticket });
  takeLive(id);
  return { kind: KIND_GATE2, title: 'Gate 2', body: 'Walk it.', repo, pr: '#250', sha: at[branch], ticket: id };
}

const SLOW = { lineageTimeout: GIT_SLOW_MS };

/** What `run` refuses with, in or out of a promise. */
async function refusalOf(run) {
  try {
    await run();
  } catch (err) {
    assert.ok(err instanceof DeckRefusal, `${err.stack}`);
    return err.message;
  }
  return assert.fail('it was not refused');
}

test('a gate1 leaves main free', async (t) => {
  tempDeck(t);
  const { work, at } = scratch(t);
  const args = gate1(work, at, 'design/x');
  let ticks = 0;
  let last = performance.now();
  let longest = 0;
  // A 5 ms step: CI's Ubuntu reads too fast for 5 ticks of 20 ms (it got 4).
  const timer = setInterval(() => {
    ticks += 1;
    longest = Math.max(longest, performance.now() - last);
    last = performance.now();
  }, 5);
  t.after(() => clearInterval(timer));
  const reads = await gateReads('deck_post', args, SLOW);
  assert.deepEqual(reads.found, {}, 'every check passed');
  assert.ok(ticks >= 5, `main kept ticking through the checks, ${ticks} times`);
  t.diagnostic(`${ticks} ticks, the longest gap ${Math.round(longest)} ms`);
});

test('every refusal reads as today', async (t) => {
  tempDeck(t);
  const { work, at } = scratch(t);
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-reads-home-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const cases = [
    ['lineage', () => gate1(work, at, 'design/stray'), SLOW, /is not on pilot's tip/],
    ['untested', () => gate1(work, at, 'design/x'), { ...SLOW, ledgerHome: home }, /has no green test run of its tree since pilot/],
    ['verdict', () => gate1(work, at, 'design/open'), SLOW, /A1 with no verdict/],
    ['conflict', () => gate2(work, at, 'feat/conflict'), {}, /conflicts with origin\/pilot in shared\.txt/],
    ['checks', () => gate2(work, at, 'feat/ci'), {}, /CI is configured at/],
  ];
  for (const [what, make, opts, words] of cases) {
    const args = make();
    const inPlace = await refusalOf(() => callTool('deck_post', args, opts));
    assert.match(inPlace, words, what);
    assert.equal(await refusalOf(() => gateReads('deck_post', args, opts)), inPlace, what);
  }
  // A wrong poster is refused before any git: this repository does not exist.
  const wrong = { kind: KIND_GATE1, author: 'pilot:pilot-qa', repo: path.join(work, 'gone') };
  assert.match(await refusalOf(() => gateReads('deck_post', wrong)), /^a gate1 is posted by /);
});

const stored = (kind) => listItems().filter((item) => item.kind === kind);

/** A run record of `ticket`, on run base `base`. */
const recordBase = (run, ticket, base) => setSlices(run.id, [{ slice: 'S1', state: 'merged' }], undefined, { slug: 'x', ticket, base });

test('a ticket that moved is refused', async (t) => {
  tempDeck(t);
  const { work, at } = scratch(t);
  const run = registerRun({ repo: work, pid: process.pid });
  const design = gate1(work, at, 'design/judged', 'A1 stands.');
  recordBase(run, design.ticket, 'pilot');
  recordVerdicts(design.ticket, 'A1 Verdict: stands');
  const read = await gateReads('deck_post', design, SLOW);
  const moves = [
    ['the base', () => recordBase(run, design.ticket, 'feat/x')],
    ['the verdicts', () => recordVerdicts(design.ticket, 'A1 Verdict: overturned: B instead')],
  ];
  for (const [what, move] of moves) {
    recordBase(run, design.ticket, 'pilot');
    assert.deepEqual(gateAsk('deck_post', design, SLOW), read.ask, `${what}: as it was read, before the move`);
    move();
    assert.equal(await refusalOf(() => callTool('deck_post', design, { ...SLOW, reads: read })), `${design.ticket} changed while its post was checked; post again`, what);
  }
  assert.equal(stored(KIND_GATE1).length, 0, 'no gate1 stored');

  const args = { ...gate2(work, at, 'feat/x', { plan: { artefact: ARTEFACT, sha: at['design/x'], sliceCount: 1 } }), author: 'pilot:pilot-qa' };
  const reads = await gateReads('deck_post', args);
  assert.equal(reads.found.plan, plan(), "the signed plan's text");
  replanTicket(args.ticket, at['design/judged']);
  assert.match(await refusalOf(() => callTool('deck_post', args, { reads })), /changed while its post was checked; post again$/, 'the plan');
  assert.equal(stored(KIND_GATE2).length, 0, 'no gate2 stored');
});

test('no reads is never no checks', async (t) => {
  tempDeck(t);
  const { work, at } = scratch(t);
  const args = gate1(work, at, 'design/stray');
  assert.match(await refusalOf(() => callTool('deck_post', args, SLOW)), /is not on pilot's tip/, 'absent: read in place');
  assert.match(await refusalOf(() => callTool('deck_post', args, { ...SLOW, reads: null })), /changed while its post was checked/, 'null: nothing was read for it');
  assert.equal(stored(KIND_GATE1).length, 0, 'no gate1 stored');
});

test('a gate2 is judged on what was read', async (t) => {
  tempDeck(t);
  const { work, at } = scratch(t);
  git(work, 'update-ref', '-d', 'refs/remotes/origin/pilot'); // the clone has no local pilot either, so the diff has no base to read
  const run = registerRun({ repo: work, pid: process.pid });
  const args = { ...gate2(work, at, 'feat/x', { plan: { artefact: ARTEFACT, sha: at['design/x'], sliceCount: 1, surface: false } }), author: 'pilot:pilot-qa', body: 'Security: not triggered' };
  recordBase(run, args.ticket, 'pilot');
  const reads = await gateReads('deck_post', args);
  assert.deepEqual(reads.found, { namesError: `git diff pilot...${at['feat/x'].slice(0, 7)} failed`, plan: plan() }, 'no copy of pilot, remote or local');
  assert.deepEqual(gateAsk('deck_post', { ...args, ticket: ` ${args.ticket} ` }), reads.ask, 'a padded id, which the store trims, reads the same ticket');
  const inPlace = await refusalOf(() => callTool('deck_post', args));
  assert.match(inPlace, /no line for E1 of the plan's edge cases.*could not be read \(git diff pilot/);
  assert.equal(await refusalOf(() => callTool('deck_post', args, { reads })), inPlace);
  const given = { ...reads, found: { names: ['agents/x.md'], plan: 'no table' } };
  const judged = await refusalOf(() => callTool('deck_post', args, { reads: given }));
  assert.match(judged, /while the feature diff changes agents\/x\.md/);
  assert.doesNotMatch(judged, /edge cases/);
});

test('a part dropped after the last merge stops the gate2', async (t) => {
  tempDeck(t);
  const { work, at } = scratch(t);
  const dir = path.join(work, 'docs', 'design', 'x');
  const part = (n, names) => fs.writeFileSync(path.join(dir, 'slices', `${n}.md`), `# ${n} Part\n\n## Behaviours\n\n${names.map((name, i) => `${i + 1}. \`${name}\` (run): seen.\n`).join('')}`);
  git(work, 'checkout', '-q', '-b', 'feat/split', at['design/x']);
  fs.mkdirSync(path.join(dir, 'slices'), { recursive: true });
  part('S1', ['a draft is saved']);
  part('S2', ['the list opens a draft']);
  fs.appendFileSync(path.join(dir, 'architecture.md'), '| S2 | the list |\n');
  git(work, 'add', 'docs');
  git(work, 'commit', '-qm', 'two parts');
  const sha = git(work, 'rev-parse', 'HEAD');
  /** A gate2's arguments with `ticket` its plan, its run's record in the worktree holding `rows` and `lines`. */
  const post = (signed, worktree = work) => {
    // The plan names slug x, so each later ticket may take the record an open ticket holds (record-ticket.mjs).
    const args = gate2(work, at, 'feat/x', { plan: { slug: 'x', artefact: ARTEFACT, sha, sliceCount: 2, ...signed } });
    setSlices(registerRun({ repo: work, pid: process.pid }).id, [{ slice: 'S1 Part', state: 'integrated' }], undefined, { slug: 'x', ticket: args.ticket, base: 'pilot', branch: 'feat/x', worktree });
    return args;
  };
  const args = post({ signed: { sha } });
  assert.deepEqual(gateAsk('deck_post', args).split, { ticket: args.ticket, worktree: work, branch: 'feat/x' });
  assert.deepEqual(gateAsk('deck_post', { ...args, repo: path.join(work, 'elsewhere') }).split, { ticket: args.ticket, worktree: work, branch: 'feat/x' }, 'posted from another folder');
  const mirror = (slices, lines, ticket = args.ticket) => fs.writeFileSync(path.join(dir, 'run.json'), JSON.stringify({ slug: 'x', ticket, slices, trailers: { S1: { at: sha, lines } } }));
  const saw = (n) => `Evidence: B${n} run: seen`;
  const read = () => gateReads('deck_post', args);
  const S1 = { slice: 'S1 Part', state: 'integrated' };

  mirror([S1], [saw(1)]);
  assert.match(await refusalOf(read), /S2 dropped the behaviour `the list opens a draft`: build it as signed$/);
  mirror([S1, { slice: 'S2 Part', state: 'planned' }], [saw(1)]);
  assert.match(await refusalOf(read), /S2 dropped the behaviour/, 'a part not started is not built');
  part('S1', ['a draft is saved', 'the list opens a draft']);
  mirror([S1], [saw(1)]);
  assert.match(await refusalOf(read), /: S1: B2 has no --trailer "Evidence: B2 run/, 'written in after the merge, with nothing seen');
  mirror([S1], [saw(1), saw(2)]);
  assert.ok((await read()).found);

  mirror([S1], [saw(1), saw(2)], null);
  assert.match(await refusalOf(read), /^the signed plan was not checked: .*names no ticket/);
  mirror([S1], [saw(1), saw(2)], 'itm_other');
  assert.match(await refusalOf(read), /^the signed plan was not checked: .*names the ticket itm_other/);
  fs.rmSync(path.join(dir, 'run.json'));
  assert.match(await refusalOf(read), /^the signed plan was not checked: .*no run record/);
  const unnamed = gate2(work, at, 'feat/x', { plan: { artefact: ARTEFACT, sha, signed: { sha } } });
  assert.equal(gateAsk('deck_post', unnamed).split, undefined, 'no record names a worktree to read');

  part('S1', ['a draft is saved']);
  const old = post({});
  mirror([S1], [], old.ticket);
  assert.equal(gateAsk('deck_post', old).base, 'pilot', 'its record is found');
  assert.ok((await gateReads('deck_post', old)).found, 'a plan with no signed version');
  const gone = post({ signed: { sha } }, path.join(work, 'gone'));
  mirror([S1], [], gone.ticket);
  assert.equal(gateAsk('deck_post', gone).split.worktree, path.join(work, 'gone'), 'its record is found');
  assert.ok((await gateReads('deck_post', gone)).found, 'a worktree that is gone');
});

test('a question posted meanwhile holds the gate', async (t) => {
  tempDeck(t);
  const { work, at } = scratch(t);
  const args = gate1(work, at, 'design/x');
  const reads = await gateReads('deck_post', args, SLOW);
  const { id } = postItem({ kind: KIND_QUESTION, title: 'Which?', body: 'A or B?\n\nResearch: none needed.', repo: work, ticket: args.ticket, blocking: true, recommended: 'A', options: ['A', 'B'] });
  const given = await refusalOf(() => callTool('deck_post', args, { ...SLOW, reads }));
  assert.ok(given.startsWith('a gate1 waits for the open blocking question it would agree over; '), given);
  assert.ok(given.includes(id), given);
  assert.equal(stored(KIND_GATE1).length, 0, 'no gate1 stored');
});

/** A signed gate2 whose landing stopped with no conflict, its land child still living: a real `node <dir>/bin/pilot.mjs land`. */
async function aLivingLand(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-reads-land-'));
  const bin = path.join(dir, 'bin', 'pilot.mjs');
  fs.mkdirSync(path.dirname(bin));
  fs.writeFileSync(bin, 'process.stdout.write("up"); setInterval(() => {}, 1000);\n');
  const child = spawn(process.execPath, [bin, 'land'], { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
  t.after(async () => {
    const gone = new Promise((resolve) => child.once('exit', resolve));
    child.kill();
    await gone;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  await new Promise((resolve) => child.stdout.once('data', resolve));
  const evidence = withTicket({ pr: '#590', sha: '0305827' }, dir, 'yellow');
  const gate = postItem({ kind: KIND_GATE2, title: 'Gate 2', body: 'Walk it.', repo: dir, ...evidence });
  addReply(gate.id, SIGN_OFF);
  beginLanding(gate.id, { worktree: dir });
  holdLanding(gate.id, child.pid);
  settleLanding(gate.id, { ok: false, line: 'NOT landed: the suite is red', code: 1 });
  return { id: gate.id, pid: child.pid };
}

test('Land again reads the list off main', async (t) => {
  tempDeck(t);
  const { id, pid } = await aLivingLand(t);
  const args = { id, text: 'Land again', author: 'pilot:pilot-lander' };
  const landing = () => listItems().find((item) => item.id === id).landing;
  const reads = await gateReads('deck_reply', args);
  assert.ok(reads.found.rows.some((row) => row.pid === pid), 'the list holds the last land');
  assert.match(await refusalOf(() => callTool('deck_reply', args, { env: {}, reads })), new RegExp(`^landing ${pid} still holds .*; nothing run$`));
  assert.equal(landing().state, 'refused');

  // The rows given decide, not a second read: a list without the child lands again.
  const without = { ...reads, found: { rows: reads.found.rows.filter((row) => row.pid !== pid) } };
  callTool('deck_reply', args, { env: { PILOT_DECK_NO_LAND: '1' }, reads: without });
  beginLanding(id, { worktree: 'w' }); // as a landing that started leaves it
  assert.match(await refusalOf(() => callTool('deck_reply', args, { env: {}, reads })), /has no refused landing to land again from \(it is running\); nothing run$/);
  // Its own child is on the landing now, and nothing was read for this one: the last land was already gone.
  holdLanding(id, pid);
  assert.match(await refusalOf(() => callTool('deck_reply', args, { env: {}, reads: null })), /\(it is running\); nothing run$/);
});

test('a bodiless report still lists its worktrees', async (t) => {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'gate-reads-report-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const repo = path.join(root, 'work');
  const qa = path.join(root, 'work-qa');
  git(root, 'init', '-q', '-b', 'main', repo);
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'root');
  git(repo, 'worktree', 'add', '-q', '-b', 'qa/x', qa);
  /** The body the lander's report is stored with on a fresh deck, `reads` taken first when asked. */
  const bodyOf = async (off) => {
    tempDeck(t);
    const evidence = withTicket({ pr: '#590', sha: '0305827' }, repo, 'yellow');
    recordBase(registerRun({ repo, pid: process.pid }), evidence.ticket, 'pilot');
    const gate = postItem({ kind: KIND_GATE2, title: 'Gate 2', body: 'Walk it.', repo, ...evidence });
    addReply(gate.id, SIGN_OFF);
    settleLanding(gate.id, { ok: true, sha: '1a2b3c4', line: 'landed feat/x on pilot at 1a2b3c4' });
    closeLanded(gate.id);
    const args = { kind: KIND_REPORT, ticket: evidence.ticket, repo, author: 'pilot:pilot-lander' };
    if (off) {
      const reads = await gateReads('deck_post', args);
      git(repo, 'worktree', 'remove', qa);
      callTool('deck_post', args, { reads });
    } else callTool('deck_post', args);
    return stored(KIND_REPORT)[0].body;
  };
  const inPlace = await bodyOf(false);
  assert.match(inPlace, /Worktrees left:\n- \S*work-qa/);
  // The worktree went after the read, so only a report filled from the given reads still names it.
  assert.equal(await bodyOf(true), inPlace);
});
