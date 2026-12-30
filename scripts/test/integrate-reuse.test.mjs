/**
 * tested-once S2 (spec 1; L3, L4): `integrate` takes a green, complete ledger row for the merge's
 * exact tree since the feature tip as the slice's proof and starts no test process. The row is
 * written by `runTests` itself, run in a clone on the slice branch as the implementer's gate runs.
 * A scratch bare origin and a scratch home per test; nothing reaches GitHub, a deck or the live ledger.
 */

// The fixture seam imports fake-home.mjs first: a home nobody passes is a temp dir.
import { gitFixture } from './lib/git-fixture.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const { integrate, runTests } = await import('../integrate.mjs');
const { githubHost } = await import('../../deck/host-github.mjs');
const { recordRun, testRunsFor } = await import('../test-ledger.mjs');
const { testCli } = await import('../test-cli.mjs');
const { MERGE_DEFERRED, scopeLine } = await import('../select-tests.mjs');

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }).trim();

/** Each run of a script appends one line to the file S2_COUNT names, then prints node --test's summary. */
const COUNT = [
  "import fs from 'node:fs';",
  "fs.appendFileSync(process.env.S2_COUNT, `${process.argv.slice(2).join(' ')}\\n`);",
  "if (process.env.PILOT_TEST_SCOPE === 'merge') console.log(process.env.S2_MERGE_LINE ?? '');",
  "console.log('ℹ pass 1');",
  "console.log('ℹ fail 0');",
  '',
].join('\n');

const PACKAGE = `${JSON.stringify({ name: 's2', private: true, scripts: { test: 'node count.mjs full', 'pilot:test-since': 'node count.mjs changed' } }, null, 2)}\n`;

function commitFile(work, file, text, message) {
  fs.writeFileSync(path.join(work, file), text);
  git(work, 'add', file);
  git(work, 'commit', '-q', '-m', message);
}

/**
 * origin.git: main holds package.json and count.mjs; pilot is main; feat/x is pilot plus one
 * commit; slice/a is feat/x plus a.txt. `work` is on feat/x, `slice` a clone on slice/a.
 */
function buildRepos(root) {
  const origin = path.join(root, 'origin.git');
  const work = path.join(root, 'work');
  const slice = path.join(root, 'slice');
  git(root, 'init', '-q', '--bare', '-b', 'main', origin);
  git(root, 'clone', '-q', origin, work);
  git(work, 'checkout', '-q', '-b', 'main');
  fs.writeFileSync(path.join(work, 'package.json'), PACKAGE);
  fs.writeFileSync(path.join(work, 'count.mjs'), COUNT);
  git(work, 'add', 'package.json', 'count.mjs');
  git(work, 'commit', '-q', '-m', 'main');
  git(work, 'push', '-q', 'origin', 'main');
  git(work, 'remote', 'set-head', 'origin', 'main');
  git(work, 'push', '-q', 'origin', 'main:pilot');
  git(work, 'checkout', '-q', '-b', 'feat/x');
  commitFile(work, 'feat.txt', 'feat\n', 'feat');
  git(work, 'push', '-q', '-u', 'origin', 'feat/x');
  git(work, 'checkout', '-q', '-b', 'slice/a');
  commitFile(work, 'a.txt', 'a\n', 'the slice');
  git(work, 'push', '-q', 'origin', 'slice/a');
  git(work, 'checkout', '-q', 'feat/x');
  git(work, 'branch', '-q', '-D', 'slice/a', 'main');
  git(root, 'clone', '-q', '-b', 'slice/a', origin, slice);
  return { origin, work, slice };
}

/** The repositories, a scratch home, and a reader of the counted runs since the last `reset`. */
function setup(t) {
  const repos = gitFixture(t, 'integrate-reuse:repos', buildRepos);
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-integrate-reuse-home-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const file = path.join(home, 'count.txt');
  process.env.S2_COUNT = file;
  const started = () => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean) : []);
  const runs = () => started().length;
  const reset = () => fs.rmSync(file, { force: true });
  return { ...repos, home, runs, started, reset };
}

/** The implementer's phase gate in the slice clone, since the feat tip: `runTests` writes its row. */
function gate({ slice, work, home }, command) {
  const since = git(work, 'rev-parse', 'HEAD');
  return runTests(slice, command ?? `npm run pilot:test-since -- --since=${since}`, { label: 'gate', where: 'implementer', since, home, slot: false });
}

/** The rows of slice/a's feature, `a`, as the ledger answers them. */
const ledgerRows = (home) => testRunsFor({ slug: 'a', home });

/** A fresh scratch home whose ledger holds `row` alone, as `recordRun` writes it. */
function homeWith(t, row) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-integrate-reuse-home-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  recordRun(row, { home });
  return home;
}

const gh = (args) => (args[0] === 'pr' && args[1] === 'view' ? JSON.stringify({ mergeable: 'MERGEABLE' }) : args[0] === 'pr' ? '[]' : 'me\n');
const quiet = { install: () => {}, host: githubHost(gh) };
const TRAILERS = ['Reviewed-by: pilot:typescript-reviewer: approve', 'Claude-Session: s'];

test('an unmoved slice is not tested again', (t) => {
  const s = setup(t);
  assert.equal(gate(s).status, 0);
  const sha7 = git(s.slice, 'rev-parse', '--short=7', 'HEAD');
  s.reset();

  const result = integrate('slice/a', { cwd: s.work, home: s.home, trailers: TRAILERS, ...quiet });

  assert.equal(result.ok, true, result.line);
  assert.equal(s.runs(), 0, 'no test process starts');
  assert.match(result.line, new RegExp(`^integrated slice/a at [0-9a-f]+ \\(base pilot@[0-9a-f]+\\): tests reused: implementer ${sha7} \\(same code\\); pushed`));
});

test('a moved base runs', (t) => {
  const s = setup(t);
  assert.equal(gate(s).status, 0);
  commitFile(s.work, 'moved.txt', 'moved\n', 'the base moved');
  s.reset();

  const result = integrate('slice/a', { cwd: s.work, home: s.home, ...quiet });

  assert.equal(result.ok, true, result.line);
  assert.equal(s.runs(), 1, 'the script runs once');
  assert.doesNotMatch(result.line, /tests reused/);
});

test('a red or deferred row runs', async (t) => {
  await t.test('red', (t) => {
    const s = setup(t);
    assert.equal(gate(s, 'node -e "process.exit(1)"').status, 1);

    const result = integrate('slice/a', { cwd: s.work, home: s.home, ...quiet });

    assert.equal(result.ok, true, result.line);
    assert.equal(s.runs(), 1);
  });
  await t.test('deferred', (t) => {
    const s = setup(t);
    assert.equal(gate(s).status, 0);
    const [green] = ledgerRows(s.home);
    const home = homeWith(t, { ...green, scope: 'selected 1 of 2 test files; 1 deferred to integrate' });
    s.reset();

    const result = integrate('slice/a', { cwd: s.work, home, ...quiet });

    assert.equal(result.ok, true, result.line);
    assert.equal(s.runs(), 1);
  });
});

// L4 as amended by itm_ce0954d114aa: the asking run's scope decides whether a deferred row may match.
test('a slice-scope run reuses a deferred slice row; integrate does not', (t) => {
  const s = setup(t);
  assert.equal(gate(s).status, 0);
  const [green] = ledgerRows(s.home);
  const home = homeWith(t, { ...green, scope: 'selected 1 of 2 test files; deferred: cargo' });
  s.reset();
  const printed = [];

  const status = testCli(['--as', 'implementer', '--scope', 'slice', '--since', green.since], { cwd: s.slice, home, print: (line) => printed.push(line) });

  assert.equal(status, 0, printed.join('\n'));
  assert.equal(s.runs(), 0, 'the slice-scope run starts no test process');
  assert.match(printed.join('\n'), /^tests reused: implementer [0-9a-f]{7} \(same code\)$/);

  const result = integrate('slice/a', { cwd: s.work, home, ...quiet });

  assert.equal(result.ok, true, result.line);
  assert.equal(s.runs(), 1, 'integrate runs the tests a deferred row left out');
});

// F1 of the principles review (L4, assumed on itm_8edab381da91): cargo runs at CI and at land, never at integrate.
test('integrate over a reused row that skipped cargo starts no test process', (t) => {
  const s = setup(t);
  assert.equal(gate(s).status, 0);
  const [green] = ledgerRows(s.home);
  const home = homeWith(t, { ...green, cargo: 'skipped' });
  s.reset();

  const result = integrate('slice/a', { cwd: s.work, home, ...quiet });

  assert.equal(result.ok, true, result.line);
  assert.deepEqual(s.started(), [], 'no node selection, no cargo');
  assert.match(result.line, /tests reused: implementer [0-9a-f]{7} \(same code\); pushed/);
  // QA still needs cargo: the same row never stands for its run.
  assert.equal(testCli(['--as', 'qa'], { cwd: s.work, home, print: () => {} }), 0);
  assert.deepEqual(s.started(), ['full']);
});

test('a reused row with no cargo skip starts no cargo', (t) => {
  const s = setup(t);
  assert.equal(gate(s).status, 0);
  assert.equal(ledgerRows(s.home)[0].cargo, null);
  s.reset();

  const result = integrate('slice/a', { cwd: s.work, home: s.home, ...quiet });

  assert.equal(result.ok, true, result.line);
  assert.deepEqual(s.started(), []);
});

// F2 of S2's review: the reuse key holds the command that ran.
test('a row with a different test command is not reused', (t) => {
  const s = setup(t);
  const since = git(s.work, 'rev-parse', 'HEAD');
  assert.equal(gate(s, `node count.mjs other --since=${since}`).status, 0);
  s.reset();

  const result = integrate('slice/a', { cwd: s.work, home: s.home, ...quiet });

  assert.equal(result.ok, true, result.line);
  assert.deepEqual(s.started(), [`changed --since=${since}`]);
});

test('an injected test command runs whatever the ledger holds', (t) => {
  const s = setup(t);
  assert.equal(gate(s).status, 0);
  s.reset();

  const result = integrate('slice/a', { cwd: s.work, home: s.home, ...quiet, test: 'node count.mjs injected' });

  assert.equal(result.ok, true, result.line);
  assert.equal(s.runs(), 1);
});

test('the reused integrate still commits and pushes', (t) => {
  const s = setup(t);
  assert.equal(gate(s).status, 0);
  s.reset();

  const result = integrate('slice/a', { cwd: s.work, home: s.home, trailers: TRAILERS, ...quiet });

  assert.equal(result.ok, true, result.line);
  assert.equal(s.runs(), 0);
  const tip = 'refs/heads/feat/x';
  assert.equal(git(s.origin, 'rev-parse', `${tip}^2`), git(s.slice, 'rev-parse', 'HEAD'), 'the slice is the merge\'s second parent on origin');
  const body = git(s.origin, 'log', '-1', '--format=%B', tip);
  for (const line of TRAILERS) assert.ok(body.includes(line), `${line} on the pushed merge`);
});

// merge-rules L5, L7: the merge asks for the narrow selection, takes its own green row again, and QA never does.
test('a merge runs at merge scope, and only a merge reuses its row', (t) => {
  const s = setup(t);
  const since = git(s.work, 'rev-parse', 'HEAD');
  const line = scopeLine({ files: ['a'], total: 9, since, deferred: [MERGE_DEFERRED] });
  process.env.S2_MERGE_LINE = line;
  t.after(() => delete process.env.S2_MERGE_LINE);
  const merge = () => integrate('slice/a', { cwd: s.work, home: s.home, push: false, ...quiet });

  const first = merge();
  assert.equal(first.ok, true, first.line);
  assert.equal(s.runs(), 1);
  assert.ok(first.line.includes(line), first.line);

  s.reset();
  git(s.work, 'reset', '-q', '--hard', since);
  const again = merge();
  assert.match(again.line, /tests reused: integrate [0-9a-f]{7}/);
  assert.equal(s.runs(), 0);

  const printed = [];
  assert.equal(testCli(['--as', 'qa', '--since', since], { cwd: s.work, home: s.home, host: null, print: (text) => printed.push(text) }), 0);
  assert.equal(s.runs(), 1, 'QA runs its own');
  assert.ok(!printed.join('\n').includes(MERGE_DEFERRED), 'at the default scope');
});

// landing-fixes S11 B1: the feature tip took a record commit after the slice's gate ran, so tip and merge both differ by it.
test('a new run record on the feature is no new code to integrate', async (t) => {
  for (const [slug, code, runs] of [['x', false, 0], ['x', true, 1], ['else', false, 1]]) {
    await t.test(`${slug}'s record${code ? ' and one more file' : ''}`, (t) => {
      const s = setup(t);
      git(s.slice, 'checkout', '-q', '-b', 'slice/x-s1');
      git(s.slice, 'push', '-q', 'origin', 'slice/x-s1');
      git(s.work, 'fetch', '-q', 'origin');
      assert.equal(gate(s).status, 0);
      const sha7 = git(s.slice, 'rev-parse', '--short=7', 'HEAD');
      s.reset();
      fs.mkdirSync(path.join(s.work, 'docs', 'design', slug), { recursive: true });
      if (code) commitFile(s.work, 'moved.txt', 'moved\n', 'the base moved');
      commitFile(s.work, `docs/design/${slug}/run.json`, `${JSON.stringify({ base: 'pilot', slices: [{ slice: 'S1 the slice', branch: 'slice/x-s1' }] })}\n`, 'run record');

      const result = integrate('slice/x-s1', { cwd: s.work, home: s.home, ...quiet });

      assert.equal(result.ok, true, result.line);
      assert.equal(s.runs(), runs, result.line);
      assert.ok(result.line.includes(runs === 0 ? `: tests reused: implementer ${sha7} (only the run record changed); pushed` : '; tests run: no green run of this code; pushed'), result.line);
    });
  }
});
