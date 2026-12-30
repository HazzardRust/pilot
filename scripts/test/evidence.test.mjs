/**
 * `pilot evidence` (fundamentalist-evidence S1; spec 2, L2, L3, A5, A8): a diff coverage figure for a feature
 * worktree, measured in a throwaway worktree it creates, installs and removes. Each test builds its own temp
 * git repo: a `base` tag, then a HEAD commit that changes `lib.mjs` and adds a green and a red test file.
 */

import { runEvidence } from '../evidence.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PILOT = fileURLToPath(new URL('../../bin/pilot.mjs', import.meta.url));
const ID = ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false'];
const git = (cwd, ...args) => execFileSync('git', [...ID, ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const worktrees = (dir) => git(dir, 'worktree', 'list', '--porcelain').split('\n').filter((l) => l.startsWith('worktree ')).length;

const PACKAGE = { name: 'fx', version: '1.0.0', private: true, scripts: { test: 'node --test' } };
// No dependency, so `npm ci` installs from the lockfile alone and fetches nothing.
const LOCK = { name: 'fx', version: '1.0.0', lockfileVersion: 3, requires: true, packages: { '': { name: 'fx', version: '1.0.0' } } };

/** A temp repo whose HEAD adds `two` to lib.mjs and two test files reaching it, one of them red. */
function fixture(t, { lock = true, pack = {}, red = 'test/red.test.mjs' } = {}) {
  const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-evidence-test-')));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const dir = path.join(tmp, 'repo');
  fs.mkdirSync(path.join(dir, 'test'), { recursive: true });
  const write = (rel, text) => fs.writeFileSync(path.join(dir, rel), text);
  git(dir, 'init', '-q', '-b', 'main');
  write('package.json', `${JSON.stringify({ ...PACKAGE, ...pack }, null, 2)}\n`);
  if (lock) write('package-lock.json', `${JSON.stringify(LOCK, null, 2)}\n`);
  write('lib.mjs', 'export const one = () => 1;\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'base');
  git(dir, 'tag', 'base');
  write('lib.mjs', 'export const one = () => 1;\nexport const two = () => 2;\nexport function three() {\n  return 3;\n}\n');
  write('test/ok.test.mjs', "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { two } from '../lib.mjs';\ntest('two', () => assert.equal(two(), 2));\n");
  write(red, "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { two } from '../lib.mjs';\ntest('red', () => assert.equal(two(), 3));\n");
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'head');
  return { dir, out: path.join(tmp, 'evidence.txt') };
}

test('a red test file still yields a figure', async (t) => {
  const { dir, out } = fixture(t);
  const evidence = await runEvidence({ dir, base: 'base', out });
  assert.ok(evidence.coverage.total > 0, JSON.stringify(evidence.coverage));
  assert.deepEqual(evidence.coverage.baselineRed, ['test/red.test.mjs']);
  const lib = evidence.coverage.files.find((f) => f.file === 'lib.mjs');
  assert.deepEqual(lib.lines.find((l) => l.n === 2).coveredBy, ['test/ok.test.mjs', 'test/red.test.mjs']);
  assert.deepEqual(lib.lines.find((l) => l.n === 4).coveredBy, [], 'three() is never called');
  const text = fs.readFileSync(out, 'utf8');
  assert.match(text, /^Diff coverage: \d+% \(\d+ of \d+ changed lines\)$/m);
  assert.equal(text.trimEnd().split('\n').at(-1), 'evidence: done');
  assert.match(text, /^Baseline-red test files: test\/red\.test\.mjs$/m);
  assert.equal(fs.existsSync(path.join(dir, 'node_modules')), false, 'nothing was installed in --dir');
});

test('the run leaves no worktree behind', async (t) => {
  for (const lock of [true, false]) {
    const { dir, out } = fixture(t, { lock, pack: lock ? {} : { dependencies: { a: '1' } } });
    const before = worktrees(dir);
    const evidence = await runEvidence({ dir, base: 'base', out });
    assert.equal(worktrees(dir), before, `lock: ${lock}`);
    if (!lock) assert.match(evidence.coverage.notRun, /how to install here.*pilot\.install/, 'a missing lock file is named, not a figure');
    const text = fs.readFileSync(out, 'utf8');
    assert.match(text, /^Diff coverage: /m);
    assert.ok(text.endsWith('\nevidence: done\n'), text);
  }
});

test('what is missing is named, not a figure', async (t) => {
  const why = async (options, change = () => {}) => {
    const { dir, out } = fixture(t, options);
    change(dir);
    const { coverage } = await runEvidence({ dir, base: 'base', out });
    assert.ok(fs.readFileSync(out, 'utf8').startsWith(`Diff coverage: not run (${coverage.notRun})\n`));
    return coverage.notRun;
  };
  assert.match(await why({ pack: { scripts: {} } }), /how to run one test file here.*pilot\.test-file/);
  assert.match(await why({ red: 'test/$id.test.mjs' }), /will not put the file name "test\/\$id\.test\.mjs"/);
  assert.match(await why({}, (dir) => git(dir, 'config', 'pilot.install', 'node -e "process.exit(4)"')), /^install failed \(node -e "process\.exit\(4\)" exit 4\)/);
  const token = `ghp_${'a1'.repeat(18)}`;
  const leaky = await why({}, (dir) => git(dir, 'config', 'pilot.install', `node -e "console.log('ghp_'+'a1'.repeat(18));process.exit(4)"`));
  assert.ok(!leaky.includes(token) && leaky.endsWith('exit 4): its output was withheld'), 'a token the install prints is withheld');
  assert.match(await why({}, (dir) => {
    git(dir, 'tag', '-f', 'base', 'HEAD');
    fs.writeFileSync(path.join(dir, 'app.py'), '');
    git(dir, 'add', 'app.py');
    git(dir, 'commit', '-q', '-m', 'python');
  }), /no Node test file reaches the change/);
});

test('a bad base is refused before any process starts', async (t) => {
  const { dir, out } = fixture(t);
  const before = worktrees(dir);
  await assert.rejects(runEvidence({ dir, base: '-x', out }), (err) => err.usage === true && /base/.test(err.message));
  assert.equal(worktrees(dir), before);
  assert.equal(fs.existsSync(out), false);
  const cli = spawnSync(process.execPath, [PILOT, 'evidence', '--dir', dir, '--base', '-x', '--out', out], { encoding: 'utf8' });
  assert.equal(cli.status, 2, cli.stderr);
  assert.equal(worktrees(dir), before);
});
