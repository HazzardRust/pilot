// tested-once S1 (spec 4; L3-L5, L8): the ledger's rows and their reuse. Scratch repositories and homes.

// Before anything reads the home directory: a test that forgets `home` writes into a temp dir.
import { gitFixture } from './lib/git-fixture.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { runTests } from '../integrate.mjs';
import { CARGO_MISSING, MERGE_DEFERRED, scopeLine } from '../select-tests.mjs';
import { recordRun, testRunsFor, testsFor, worktreeTree } from '../test-ledger.mjs';
import { testCli } from '../test-cli.mjs';

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }).trim();

function tmp(t, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `pilot-test-ledger-${name}-`));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/**
 * `{ cwd, sha }`: a repository on `slice/demo-s1` with one commit holding a file and a run record,
 * built once per process and restored before each test (test-body-git S13's fixture).
 */
const repo = (t) => gitFixture(t, 'ledger-repo', (cwd) => {
  git(cwd, 'init', '-q', '-b', 'slice/demo-s1');
  fs.writeFileSync(path.join(cwd, 'a.txt'), 'a\n');
  fs.mkdirSync(path.join(cwd, 'docs', 'design', 'x'), { recursive: true });
  fs.writeFileSync(path.join(cwd, 'docs', 'design', 'x', 'run.json'), '{"slices":[]}\n');
  git(cwd, 'add', '.');
  git(cwd, 'commit', '-q', '-m', 'one');
  return { cwd, sha: git(cwd, 'rev-parse', 'HEAD') };
});

/** The command every hand-made row ran, and every reuse below asks for. */
const CMD = 'npm test';

/** Whether the tests of `asked` are reused; on the exact tree no repository is read, so any folder does. */
const reuses = (asked) => testsFor({ cwd: os.tmpdir(), full: CMD, ...asked }).reused;

const ledgerOf = (home) => path.join(home, '.claude', 'pilot', 'tests', 'ledger.jsonl');
const rowsOf = (home) => fs.readFileSync(ledgerOf(home), 'utf8').trim().split('\n').map((line) => JSON.parse(line));

/** A row as `runTests` writes it at commit `sha` on worktree `tree`, `over` laid on top. */
function row({ sha, tree }, over = {}) {
  return {
    where: 'implementer', branch: 'slice/demo-s1', sha, tree, since: null, scope: null, command: CMD, cargo: null, exit: 0, minutes: 0.01, ...over,
  };
}

test('a run writes one row with its own exit', (t) => {
  const { cwd, sha: head } = repo(t);
  const home = tmp(t, 'home');
  const tree = worktreeTree(cwd);
  const red = runTests(cwd, 'node -e "process.exit(3)"', { label: 'red', where: 'integrate', home, slot: false });
  assert.equal(red.status, 3);
  assert.equal(typeof red.minutes, 'number');
  const { exit, where, branch, slug, sha } = rowsOf(home)[0];
  assert.deepEqual({ exit, where, tree: rowsOf(home)[0].tree, branch, slug, sha },
    { exit: 3, where: 'integrate', tree, branch: 'slice/demo-s1', slug: 'demo', sha: head });
  runTests(cwd, 'node -e "process.exit(0)"', { label: 'green', where: 'integrate', home, slot: false });
  assert.deepEqual(rowsOf(home).map((row) => row.exit), [3, 0]);
  if (process.platform !== 'win32') assert.equal(fs.statSync(ledgerOf(home)).mode & 0o777, 0o600);
});

test('a red row is never reused', (t) => {
  const { cwd, sha } = repo(t);
  const home = tmp(t, 'home');
  const tree = worktreeTree(cwd);
  recordRun(row({ sha, tree }, { exit: 3 }), { home });
  assert.equal(reuses({ tree, since: null, home, command: CMD }), false);
  recordRun(row({ sha, tree }, { scope: 'selected 2 of 9 test files since abc1234; cargo deferred to integrate' }), { home });
  assert.equal(reuses({ tree, since: null, home, command: CMD }), false);
  recordRun(row({ sha, tree }, { exit: '3' }), { home });
  assert.equal(reuses({ tree, since: null, home, command: CMD }), false);
  // A row that skipped cargo is complete only to integrate, which runs no cargo, or to a slice-scope run.
  recordRun(row({ sha, tree }, { cargo: 'skipped' }), { home });
  assert.equal(reuses({ tree, since: null, home, command: CMD }), false);
  assert.equal(reuses({ tree, since: null, home, command: CMD, scope: 'integrate' }), true);
  assert.equal(reuses({ tree, since: null, home, command: CMD, scope: 'slice' }), true);
  assert.equal(reuses({ tree, since: null, home, command: 'npm run other', scope: 'integrate' }), true, 'npm test ran everything, whatever is asked');
  assert.equal(reuses({ tree, since: null, home }), false, 'no command asked, none reused');
  recordRun(row({ sha, tree }), { home });
  assert.equal(reuses({ tree, since: null, home, command: CMD }), true);
});

test('reuse is the exact tree', (t) => {
  const { cwd, sha } = repo(t);
  const home = tmp(t, 'home');
  fs.writeFileSync(path.join(cwd, 'untracked.txt'), 'one\n');
  const since = sha;
  const tree = worktreeTree(cwd);
  recordRun(row({ sha, tree }, { since }), { home });
  assert.ok(reuses({ tree, since, home, command: CMD }));
  // Another since is not the same run; a full row stands for any since.
  assert.equal(reuses({ tree, since: 'b'.repeat(40), home, command: CMD }), false);
  fs.writeFileSync(path.join(cwd, 'docs', 'design', 'x', 'run.json'), '{"slices":[1]}\n');
  assert.ok(reuses({ tree: worktreeTree(cwd), since, home, command: CMD }), 'run.json is taken from HEAD');
  fs.writeFileSync(path.join(cwd, 'untracked.txt'), 'onf\n');
  const changed = worktreeTree(cwd);
  assert.equal(reuses({ tree: changed, since, home, command: CMD }), false);
  const other = tmp(t, 'other');
  // recordRun stamps this process's platform and node over a caller's, so another's row is written as it would land.
  recordRun(row({ sha, tree: changed }, { platform: 'elsewhere', node: 0 }), { home: other });
  const [mine] = rowsOf(other);
  assert.deepEqual([mine.platform, mine.node, mine.slug], [process.platform, Number(process.versions.node.split('.')[0]), 'demo']);
  fs.writeFileSync(ledgerOf(other), [{ platform: process.platform === 'win32' ? 'linux' : 'win32' }, { node: mine.node - 1 }]
    .map((over) => JSON.stringify({ ...mine, ...over })).join('\n') + '\n');
  assert.equal(reuses({ tree: changed, since, home: other, command: CMD }), false, 'another platform or node is not this run');
  recordRun(row({ sha, tree: changed }), { home: other });
  assert.ok(reuses({ tree: changed, since, home: other, command: CMD }), 'a full row stands for any since');
  assert.deepEqual([testRunsFor({ slug: 'demo', home: other }).length, testRunsFor({ slug: 'else', home: other }).length], [3, 0]);
});

test('pilot test reuses a green tree', (t) => {
  const { cwd, sha } = repo(t);
  const home = tmp(t, 'home');
  const counter = path.join(tmp(t, 'count'), 'count.txt');
  const script = path.join(path.dirname(counter), 'suite.cjs');
  fs.writeFileSync(script, `require('fs').appendFileSync(${JSON.stringify(counter)}, 'x');\n`);
  git(cwd, 'config', '--local', 'pilot.test', `node "${script}"`);
  const out = [];
  const print = (line) => out.push(line);
  assert.equal(testCli(['--as', 'implementer', '--since', 'HEAD'], { cwd, home, print }), 0);
  assert.equal(fs.readFileSync(counter, 'utf8'), 'x');
  assert.equal(testCli(['--as', 'implementer', '--since', 'HEAD'], { cwd, home, print }), 0);
  assert.equal(fs.readFileSync(counter, 'utf8'), 'x', 'no test process for a green tree');
  assert.match(out.at(-1), new RegExp(`^tests reused: implementer ${sha.slice(0, 7)} \\(same code\\)$`));
  fs.writeFileSync(path.join(cwd, 'a.txt'), 'b\n');
  assert.equal(testCli(['--as', 'implementer', '--since', 'HEAD'], { cwd, home, print }), 0);
  assert.equal(fs.readFileSync(counter, 'utf8'), 'xx', 'a changed tree runs');
  assert.equal(rowsOf(home).at(-1).where, 'implementer');
});

test('a same-size edit right after a run is a changed tree', (t) => {
  const { cwd } = repo(t);
  // The index, a.txt's entry in it and the edit all in one second: git tells a same-size,
  // same-second edit from no edit only by its racy-git rule, an entry no older than the index.
  // Red only where a copied file is stamped now (Linux); Windows' copy keeps the mtime.
  const second = new Date('2026-01-01T00:00:00Z');
  const file = path.join(cwd, 'a.txt');
  fs.utimesSync(file, second, second);
  git(cwd, 'update-index', '--refresh');
  fs.utimesSync(path.join(cwd, '.git', 'index'), second, second);
  const before = worktreeTree(cwd);
  fs.writeFileSync(file, 'b\n');
  fs.utimesSync(file, second, second);
  assert.notEqual(worktreeTree(cwd), before, 'a.txt rewritten to the same size in the same second');
});

test('no row from inside the suite', (t) => {
  const { cwd } = repo(t);
  const saved = process.env.PILOT_GATE_HOME_STORE;
  process.env.PILOT_GATE_HOME_STORE = path.join(tmp(t, 'store'), 'deck.json');
  t.after(() => (saved === undefined ? delete process.env.PILOT_GATE_HOME_STORE : (process.env.PILOT_GATE_HOME_STORE = saved)));
  const run = runTests(cwd, 'node -e "process.exit(0)"', { label: 'nested', where: 'integrate', slot: false });
  assert.equal(run.status, 0);
  assert.equal(fs.existsSync(ledgerOf(os.homedir())), false);
});

// merge-rules L7: a merge's narrowed run is partial, so only another merge may take it.
test('a narrowed merge row is reused by integrate alone', (t) => {
  const { cwd, sha } = repo(t);
  const home = tmp(t, 'home');
  const tree = worktreeTree(cwd);
  const since = 'a'.repeat(40);
  const scope = scopeLine({ files: ['a'], total: 9, since, deferred: [MERGE_DEFERRED] });
  recordRun(row({ sha, tree }, { where: 'integrate', since, scope }), { home });
  const asked = (scope) => reuses({ tree, since, home, command: CMD, scope });
  assert.equal(asked('integrate'), true);
  assert.equal(asked(null), false, 'QA, land and the gate1 check ask with no scope');
  assert.equal(asked('slice'), false, 'a slice gate runs more than a merge does');
});

// landing-fixes S11 (spec 18): the newest run of the same code decides, whatever its size.
test('a later red run cancels an older green one, and an injected one says nothing', (t) => {
  const { cwd, sha } = repo(t);
  const home = tmp(t, 'home');
  const tree = worktreeTree(cwd);
  const asked = () => testsFor({ cwd, tree, home, command: CMD, full: CMD, slug: 'demo' });
  assert.deepEqual(asked(), { reused: false, since: null, line: 'tests run: no green run of this code' });
  recordRun(row({ sha, tree }), { home });
  recordRun(row({ sha, tree }, { exit: 1, since: 'injected' }), { home });
  assert.equal(asked().line, `tests reused: implementer ${sha.slice(0, 7)} (same code)`);
  recordRun(row({ sha, tree }, { exit: 1, since: 'c'.repeat(40), scope: 'selected 1 of 9 test files since ccccccc', command: 'npm run other' }), { home });
  assert.equal(asked().line, `tests run: the last run of this code was red (implementer ${sha.slice(0, 7)})`);
  // A green selection after it does not bring the older full run back.
  recordRun(row({ sha, tree }, { since: 'c'.repeat(40), scope: 'selected 1 of 9 test files since ccccccc' }), { home });
  assert.equal(asked().reused, false);
  recordRun(row({ sha, tree }), { home });
  assert.equal(asked().reused, true);
});

test('a complete full run stands for any request, a partial one never', (t) => {
  const { cwd, sha } = repo(t);
  const tree = worktreeTree(cwd);
  const since = 'c'.repeat(40);
  const FULL = scopeLine({ files: null, reason: 'scripts/gate.mjs changed' });
  const ran = { since, command: `npm run pilot:test-since -- --since=${since}`, full: CMD };
  for (const [name, over, stands] of [
    ['the selection fell back to the full suite', { ...ran, scope: FULL }, true],
    ['it left something out', { ...ran, scope: scopeLine({ files: null, reason: 'scripts/gate.mjs changed', deferred: ['x'] }) }, false],
    ['it skipped cargo', { ...ran, scope: FULL, cargo: 'skipped' }, false],
    ['a selection', { ...ran, scope: scopeLine({ files: ['a', 'b'], total: 9, since }) }, false],
    ['a selection that printed no scope', { ...ran, scope: null }, false],
    ["another repository command run in full", { command: 'make check' }, false],
  ]) {
    const home = tmp(t, 'home');
    recordRun(row({ sha, tree }, over), { home });
    for (const asked of [{ command: CMD }, { command: `npm run pilot:test-since -- --since=${sha}`, since: sha }]) {
      assert.equal(testsFor({ cwd, tree, home, full: CMD, slug: 'demo', ...asked }).reused, stands, `${name}, asked ${asked.command}`);
    }
  }
});

test('a green run speaks only for its own command', (t) => {
  const { cwd, sha } = repo(t);
  const home = tmp(t, 'home');
  const tree = worktreeTree(cwd);
  const since = 'c'.repeat(40);
  recordRun(row({ sha, tree }), { home });
  recordRun(row({ sha, tree }, { since, command: `npm run pilot:test-since -- --since=${since}`, full: CMD, scope: 'full suite: package.json changed' }), { home });
  assert.equal(testsFor({ cwd, tree, home, command: 'python -m unittest', full: 'python -m unittest' }).line, 'tests run: no green run of this code');
  assert.equal(testsFor({ cwd, tree, home, command: CMD, full: CMD }).reused, true, 'and still for that one');
});

test('a later red run past a new record cancels the green one, whatever branch it ran on', (t) => {
  const { cwd, sha } = repo(t);
  const home = tmp(t, 'home');
  const tree = worktreeTree(cwd);
  recordRun(row({ sha, tree }), { home });
  fs.mkdirSync(path.join(cwd, 'docs', 'design', 'demo'), { recursive: true });
  fs.writeFileSync(path.join(cwd, 'docs', 'design', 'demo', 'run.json'), '{}\n');
  git(cwd, 'add', '.');
  git(cwd, 'commit', '-q', '-m', 'run record');
  const asked = () => testsFor({ cwd, tree, home, command: CMD, full: CMD, slug: 'demo' });
  fs.writeFileSync(path.join(cwd, 'a.txt'), 'other code\n');
  recordRun(row({ sha, tree: worktreeTree(cwd) }, { exit: 1, branch: null }), { home });
  assert.equal(asked().reused, true, 'red on other code says nothing');
  git(cwd, 'checkout', '-q', '--', 'a.txt');
  // Asked for the record's tree, so the red one before it differs by the record alone.
  recordRun(row({ sha, tree }, { exit: 1, branch: null }), { home });
  assert.equal(testsFor({ cwd, tree: worktreeTree(cwd), home, command: CMD, full: CMD, slug: 'demo' }).line, `tests run: the last run of this code was red (implementer ${sha.slice(0, 7)})`);
});

test('a red run past a new record cancels CI proof too', (t) => {
  const { cwd, sha } = repo(t);
  const home = tmp(t, 'home');
  const tree = worktreeTree(cwd);
  recordRun(row({ sha, tree }, { exit: 1, branch: null }), { home });
  fs.mkdirSync(path.join(cwd, 'docs', 'design', 'demo'), { recursive: true });
  fs.writeFileSync(path.join(cwd, 'docs', 'design', 'demo', 'run.json'), '{}\n');
  git(cwd, 'add', '.');
  git(cwd, 'commit', '-q', '-m', 'run record');
  const answer = testsFor({ cwd, tree: worktreeTree(cwd), home, command: CMD, full: CMD, slug: 'demo', proof: () => ({ tree, line: 'ci proved x' }) });
  assert.equal(answer.line, `tests run: the last run of this code was red (implementer ${sha.slice(0, 7)})`);
  assert.equal(answer.since, null);
});

test('a stopped landing says nothing of the code, unless a test failed, it was quiet, or an older run was red', (t) => {
  const { cwd, sha } = repo(t);
  const tree = worktreeTree(cwd);
  const hang = path.join(tmp(t, 'hang'), 'hang.mjs');
  fs.writeFileSync(hang, "console.log(process.argv[2]);\nsetTimeout(() => {}, 30_000);\n");
  const asked = (home) => testsFor({ cwd, tree, home, command: CMD, full: CMD, slug: 'demo', proof: () => ({ tree, line: 'ci proved x' }) });
  const land = (home, says, limits) => runTests(cwd, `node "${hang}" "${says}"`, { label: 'stopped', where: 'land', home, slot: false, ...limits });
  const red = `tests run: the last run of this code was red (land ${sha.slice(0, 7)})`;
  const total = { limitMs: 3000 };

  const home = tmp(t, 'home');
  land(home, '✔ a pass (1ms)', total);
  assert.deepEqual([rowsOf(home)[0].exit, rowsOf(home)[0].unfinished], ['ETIMEDOUT', true]);
  assert.equal(asked(home).line, 'tests reused: ci proved x (same code)');

  const failed = tmp(t, 'home');
  land(failed, '✖ broken (1ms)', total);
  assert.equal(asked(failed).line, red, 'a failed test');

  const aborted = tmp(t, 'home');
  land(aborted, 'error: test failed, to rerun pass --test deck', total);
  assert.equal(asked(aborted).line, red, 'a Rust test program that ended before it named one');

  // Its parent hangs, so only the failed child's own line, an indented one, is printed.
  const nested = tmp(t, 'home');
  const suite = path.join(tmp(t, 'nested'), 'nested.test.mjs');
  fs.writeFileSync(suite, `import { describe, it } from 'node:test';
describe('parent', () => {
  it('broken child', () => { throw new Error('broken'); });
  it('hangs', () => new Promise((resolve) => setTimeout(resolve, 30_000)));
});
`);
  const { NODE_TEST_CONTEXT: context } = process.env;
  delete process.env.NODE_TEST_CONTEXT; // the planted suite is a run of its own
  try {
    runTests(cwd, `node --test --test-reporter=spec "${suite}"`, { label: 'nested', where: 'land', home: nested, slot: false, limitMs: 6000 });
  } finally {
    if (context !== undefined) process.env.NODE_TEST_CONTEXT = context;
  }
  assert.equal(rowsOf(nested)[0].exit, 'ETIMEDOUT');
  assert.equal(asked(nested).line, red, 'a failed test inside one that hangs');

  const quiet = tmp(t, 'home');
  land(quiet, '✔ a pass (1ms)', { quietMs: 3000 });
  assert.equal(asked(quiet).line, red, 'a quiet stop');

  // As a pilot from before the mark wrote it.
  const unmarked = tmp(t, 'home');
  recordRun(row({ sha, tree }, { where: 'land', exit: 'ETIMEDOUT' }), { home: unmarked });
  assert.equal(asked(unmarked).line, red, 'a row without the mark');
  recordRun(row({ sha, tree }, { where: 'sync', exit: 'ETIMEDOUT', unfinished: true }), { home: unmarked });
  assert.equal(asked(unmarked).line, red, 'an older red run still decides');
});

test('a run on a computer with no cargo is not a complete one', (t) => {
  const { cwd } = repo(t);
  const home = tmp(t, 'home');
  runTests(cwd, `node -e "console.log('${CARGO_MISSING}')"`, { label: 'green', where: 'qa', home, slot: false });
  assert.equal(rowsOf(home)[0].cargo, 'skipped');
});
