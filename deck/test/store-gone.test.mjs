/**
 * An imported store waits on nothing from the old machine (portable-store S6; spec 8, 11; A3): a landing the source
 * left running or queued reads interrupted, naming the source host, and a landed one is left as it is; each open
 * run's worktree missing here gets one printed rebuild line. Every fixture is written by the deck's own writers.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { KIND_GATE2 } from '../items.mjs';
import { markGone, rebuildLines } from '../store-gone.mjs';
import { exportStore, importStore } from '../store-move.mjs';
import { queueLanding } from '../store-items.mjs';
import { storeText } from '../store-text.mjs';
import { beginLanding, postItem, registerRun, setSlices, settleLanding } from '../store.mjs';
import { storedDeck, tempDeck, withTicket } from '../testUtils.mjs';

const AT = '2026-11-28T10:00:00.000Z';

function aDir(t, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `pilot-gone-${name}-`));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const aGate2 = (repo) => postItem({ kind: KIND_GATE2, title: 'Gate 2', body: 'Walk it.', repo, ...withTicket({ pr: '#250', sha: '0305827' }, repo, 'yellow') });

test('a running landing reads interrupted', (t) => {
  tempDeck(t);
  const repo = aDir(t, 'repo');
  const running = aGate2(repo);
  const queued = aGate2(repo);
  const landed = aGate2(repo);
  beginLanding(running.id, { worktree: repo });
  queueLanding(queued.id, running.id);
  beginLanding(landed.id, { worktree: repo });
  settleLanding(landed.id, { ok: true, sha: '1a2b3c4d', line: 'landed feat/x on pilot at 1a2b3c4' });
  const before = storedDeck();
  const landedBefore = structuredClone(before.items.find((item) => item.id === landed.id));

  const after = markGone(before, 'old-laptop', AT);
  const of = (id) => after.items.find((item) => item.id === id);

  for (const id of [running.id, queued.id]) {
    assert.equal(of(id).landing.state, 'interrupted', id);
    assert.match(of(id).landing.line, /interrupted on old-laptop/);
    assert.equal(of(id).landing.pid, undefined);
  }
  assert.deepEqual(of(landed.id), landedBefore, 'a landed landing is unchanged');
});

test('a missing worktree gets one rebuild line', (t) => {
  tempDeck(t);
  const here = aDir(t, 'here');
  const gone = path.join(os.tmpdir(), `pilot-gone-missing-${process.pid}`);
  const present = registerRun({ repo: aDir(t, 'alpha'), pid: process.pid });
  setSlices(present.id, [], undefined, { slug: 'alpha', branch: 'feat/alpha', worktree: here });
  const missingRepo = aDir(t, 'beta');
  const missing = registerRun({ repo: missingRepo, pid: process.pid });
  setSlices(missing.id, [], undefined, { slug: 'beta', branch: 'feat/beta', worktree: gone });

  const lines = rebuildLines(storedDeck(), (file) => fs.existsSync(file));

  assert.equal(lines.length, 1, lines.join('\n'));
  assert.match(lines[0], /^git -C .+ worktree add .+ feat\/beta$/);
  assert.ok(lines[0].includes(gone), lines[0]);
});

test('an unfinished record no run is open on gets no rebuild line (QA J3)', () => {
  const at = (name) => path.resolve(os.tmpdir(), `pilot-gone-j3-${name}`);
  const record = (slug) => ({ slug, branch: `feat/${slug}`, worktree: at(`${slug}-wt`), slices: [{ slice: 'S1', branch: `slice/${slug}-s1`, worktree: at(`${slug}-s1`) }] });
  const deck = {
    runs: [{ id: 'run_a', repo: at('open'), slices: [] }],
    records: [
      { repo: at('abandoned'), record: record('abandoned') },
      { repo: at('open'), record: record('older') },
      { repo: at('open'), record: record('newest') },
    ],
  };
  const lines = rebuildLines(deck, () => false);
  assert.deepEqual(lines.map((line) => line.split(' ').at(-1)), ['feat/newest', 'slice/newest-s1'], lines.join('\n'));
});

// A crafted bundle is the input here, so these decks are written as an attacker would write them, not by the deck.
test("a bundle's host reaches the landing line inert", () => {
  const deck = { items: [{ id: 'itm_a', replies: [], landing: { state: 'running', pid: 1 } }] };
  const rlo = String.fromCodePoint(0x202e);
  assert.equal(markGone(deck, `evil\x1b[31m${rlo}host`, AT).items[0].landing.line.split(':')[0], 'landing interrupted on evil?[31m?host');
  assert.match(markGone(deck, { not: 'a host' }, AT).items[0].landing.line, /interrupted on the old machine/);
  assert.equal(deck.items[0].landing.state, 'running', 'the deck passed in is not changed');
});

test("a bundle's branch reaches the rebuild line quoted, or not at all", () => {
  const runs = (branch) => ({ runs: [{ id: 'run_a', repo: path.resolve(os.tmpdir(), 'pilot-gone-r'), worktree: path.resolve(os.tmpdir(), 'pilot-gone-wt'), branch }] });
  const branchOf = (branch) => {
    const [line] = rebuildLines(runs(branch), () => false);
    return line.slice(line.indexOf('pilot-gone-wt') + 'pilot-gone-wt'.length).replace(/^'? /, '');
  };
  const [open, close] = [String.fromCodePoint(0x2018), String.fromCodePoint(0x2019)];
  // Literal per shell: PowerShell on win32 doubles every single-quote character it reads, sh elsewhere closes and reopens.
  const expected = process.platform === 'win32'
    ? { subshell: "'feat/$(calc)`x`'", ascii: "'feat/a''; calc; ''b'", smart: `'feat/a${close}${close}; calc; ${open}${open}b'` }
    : { subshell: "'feat/$(calc)`x`'", ascii: "'feat/a'\\''; calc; '\\''b'", smart: `'feat/a${close}; calc; ${open}b'` };
  assert.equal(branchOf('feat/$(calc)`x`'), expected.subshell);
  assert.equal(branchOf("feat/a'; calc; 'b"), expected.ascii);
  assert.equal(branchOf(`feat/a${close}; calc; ${open}b`), expected.smart);
  assert.equal(branchOf('feat/a,b'), "'feat/a,b'");
  assert.deepEqual(rebuildLines(runs('--force'), () => false), [], 'an argument git would read as an option gets no line');
});

test('on win32 a branch PowerShell or cmd would split or chain gets no rebuild line', { skip: process.platform !== 'win32' }, () => {
  const runs = (branch) => ({ runs: [{ id: 'run_a', repo: path.resolve(os.tmpdir(), 'pilot-gone-r'), worktree: path.resolve(os.tmpdir(), 'pilot-gone-wt'), branch }] });
  assert.equal(rebuildLines(runs('feat/plain'), () => false).length, 1, 'a plain branch still gets its line');
  for (const branch of ['x" -c core.fsmonitor=calc "', 'feat/a&calc', 'feat/a|calc', 'feat/a<b', 'feat/a>b', 'feat/a^b', 'feat/%PATH%']) {
    assert.deepEqual(rebuildLines(runs(branch), () => false), [], branch);
  }
  const hostileRepo = { runs: [{ id: 'run_a', repo: path.resolve(os.tmpdir(), 'r&calc'), worktree: path.resolve(os.tmpdir(), 'pilot-gone-wt'), branch: 'feat/plain' }] };
  assert.deepEqual(rebuildLines(hostileRepo, () => false), [], 'the repository is held to it too');
});

test('invisible characters a bundle carries print as ?', () => {
  const deck = { items: [{ id: 'itm_a', replies: [], landing: { state: 'running', pid: 1 } }] };
  const hidden = [0x00ad, 0x061c, 0x200b, 0x200c, 0x200d, 0x2060, 0xfeff].map((code) => String.fromCodePoint(code)).join('');
  assert.equal(markGone(deck, `ho${hidden}st`, AT).items[0].landing.line.split(':')[0], 'landing interrupted on ho???????st');
});

test('an import marks the landing interrupted and prints the rebuild line', (t) => {
  tempDeck(t);
  const repo = aDir(t, 'repo');
  const gate = aGate2(repo);
  beginLanding(gate.id, { worktree: repo });
  const run = registerRun({ repo, pid: process.pid });
  setSlices(run.id, [], undefined, { slug: 'moved', branch: 'feat/moved', worktree: path.join(os.tmpdir(), `pilot-gone-moved-${process.pid}`) });
  const file = path.join(aDir(t, 'bundle'), 'moved.pilotstore');
  const quiet = () => ({ status: 0, stdout: '', stderr: '' });
  assert.equal(exportStore([file], { git: quiet, host: 'source-host', out() {}, err() {} }), 0);

  const target = tempDeck(t);
  const said = [];
  const code = importStore([file], { storePid: () => null, out: (line) => said.push(line), err: (line) => said.push(line) });

  assert.equal(code, 0, said.join('\n'));
  const landing = JSON.parse(storeText(target)).items.find((item) => item.id === gate.id).landing;
  assert.equal(landing.state, 'interrupted');
  assert.match(landing.line, /interrupted on source-host/);
  assert.equal(said.filter((line) => /^rebuild: git -C .* worktree add .* feat\/moved$/.test(line)).length, 1, said.join('\n'));
});

test('no open run, or a finished one, gets no rebuild line', (t) => {
  tempDeck(t);
  const run = registerRun({ repo: aDir(t, 'gamma'), pid: process.pid });
  setSlices(run.id, [], undefined, { slug: 'gamma', branch: 'feat/gamma', worktree: path.join(os.tmpdir(), `pilot-gone-none-${process.pid}`), finished: 'landed' });
  assert.deepEqual(rebuildLines(storedDeck(), () => false), []);
  assert.deepEqual(rebuildLines({ items: [] }, () => false), []);
});
