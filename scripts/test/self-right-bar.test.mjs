/**
 * self-right S2 (spec 8; E5, E6): the bar a fix must be inside to go on, counted on real commits, and the ops that
 * record what the command and the second reader said of it.
 */

import '../../deck/test/no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { eventsOf, openRight, rightsOf } from '../../deck/rights.mjs';
import { tempDeck } from '../../deck/testUtils.mjs';
import { git as gitAt } from '../pilot-branch.mjs';
import { barOf, isProtected } from '../self-right-bar.mjs';
import { main as selfRight } from '../self-right.mjs';

const lines = (count, word = 'x') => `${word}\n`.repeat(count);

/** A repository whose first commit holds `files`; `commit(files, message)` adds one, null deleting, and returns its sha. */
function aRepo(t, files = { 'src/a.js': 'start\n' }) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-bar-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }));
  const repo = path.join(root, 'repo');
  fs.mkdirSync(repo);
  const git = (...args) => gitAt(repo, ...args);
  git('init', '-q', '-b', 'ann-pilot');
  for (const [key, value] of [['user.name', 'Ann'], ['user.email', 'ann@example.com'], ['commit.gpgsign', 'false'], ['core.autocrlf', 'false']]) git('config', key, value);
  const commit = (changed, message = 'change') => {
    for (const [name, text] of Object.entries(changed)) {
      const file = path.join(repo, name);
      if (text === null) fs.rmSync(file);
      else {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, text);
      }
    }
    git('add', '-A');
    git('commit', '-q', '-m', message);
    return git('rev-parse', 'HEAD');
  };
  const base = commit(files);
  /** The bar's answer for one commit of `changed` on the base. */
  const bar = (changed) => {
    git('checkout', '-q', '--detach', base);
    return barOf(git, base, commit(changed));
  };
  return { repo, git, base, bar, commit };
}

const sixFiles = (count) => Object.fromEntries(Array.from({ length: count }, (_, i) => [`src/n${i}.js`, 'x\n']));

test('101 lines are refused and 100 taken', (t) => {
  const { bar } = aRepo(t);
  assert.deepEqual(bar({ 'src/b.js': lines(101) }), { ok: false, why: 'over the bar: 101 of 100 lines' });
  assert.deepEqual(bar({ 'src/b.js': lines(100) }), { ok: true });
  assert.deepEqual(bar({ 'src/b.js': lines(100), 'test/b.test.js': lines(60) }), { ok: true });
  assert.deepEqual(bar({ 'src/a.js': lines(100) }), { ok: false, why: 'over the bar: 101 of 100 lines' }, 'a removed line counts');
  assert.deepEqual(bar(sixFiles(5)), { ok: true });
  assert.deepEqual(bar(sixFiles(6)), { ok: false, why: 'over the bar: 6 of 5 files' });
  assert.deepEqual(bar({ 'test/b.test.js': lines(200) }), { ok: true });
  assert.deepEqual(bar({ 'test/b.test.js': lines(201) }), { ok: false, why: 'over the bar: 201 of 200 test lines' });
});

test('an attribute the fix adds hides no line', (t) => {
  const { bar } = aRepo(t);
  assert.deepEqual(bar({ '.gitattributes': '*.js -diff\n', 'src/b.js': lines(1000) }), { ok: false, why: 'over the bar: src/b.js is binary, so its lines cannot be counted' });
});

test('a test is told by its place or its name', (t) => {
  const { bar } = aRepo(t);
  for (const name of ['src/a.test.mjs', 'src/a.spec.ts', 'tests/test_a.py', 'pkg/a_test.go', 'src/__tests__/a.js', 'test_a.py']) {
    assert.equal(bar({ [name]: lines(150) }).ok, true, name);
  }
  for (const name of ['src/latest.js', 'src/contest/a.js', 'src/testUtils.mjs', 'api/v1.spec.yaml']) assert.equal(bar({ [name]: lines(150) }).ok, false, name);
});

test('a protected path is refused', (t) => {
  for (const name of [
    '.github/workflows/gate.yml', '.gitlab-ci.yml', 'scripts/gate.mjs', 'package.json', 'hooks/stop-gate.js', 'Hooks/stop-gate.js', '.mcp.json',
    'settings.json', '.claude/settings.local.json', 'supabase/migrations/1_a.sql', 'scripts/self-right-bar.mjs', 'scripts/test/self-right-bar.test.mjs',
    'agents/pilot-self-right-reader.md', 'deck/rights.mjs', 'deck/right-agents.mjs', 'deck/self-righter.mjs', 'scripts/sync.mjs', 'scripts/checks.mjs', 'scripts/git-view.mjs', 'scripts/worktrees.mjs', 'deck/landing.mjs',
  ]) assert.equal(isProtected(name), true, name);
  for (const name of ['deck/items.mjs', 'src/hooks/useTotal.js', 'src/copyrights.mjs', 'docs/landing.md']) assert.equal(isProtected(name), false, name);

  const { bar } = aRepo(t, { 'hooks/a.js': 'one\n', 'src/a.js': 'start\n' });
  assert.deepEqual(bar({ 'hooks/a.js': 'two\n' }), { ok: false, why: 'over the bar: hooks/a.js is protected' });
  assert.deepEqual(bar({ 'hooks/a.js': null, 'src/moved.js': 'one\n' }), { ok: false, why: 'over the bar: hooks/a.js is protected' }, 'a rename out of it');
});

/** A right on `repo` with its fix agent's edits as given, and `pilot self-right <…>` run in its worktree. */
function aFix(t, changed) {
  tempDeck(t);
  const { repo, base, git } = aRepo(t);
  const { id } = openRight(repo, { kind: 'problem', branch: 'ann-pilot', base, text: 'the total is off' });
  const cwd = rightsOf(repo)[0].worktree;
  const suites = [];
  const said = (...argv) => {
    const out = [];
    const push = (line) => out.push(line);
    const run = (file, args, options) => {
      const child = spawnSync(file, args, { ...options, encoding: 'utf8', windowsHide: true });
      push(child.stdout);
      return child.status;
    };
    const code = selfRight(argv, { cwd, out: push, err: push, run, suite: (dir) => { suites.push(dir); return 0; } });
    return { code, text: out.join('\n') };
  };
  for (const [name, text] of Object.entries(changed)) fs.writeFileSync(path.join(cwd, name), text);
  assert.equal(said('work', 'save', 'my reasoning').code, 0);
  return { id, cwd, said, suites, state: () => rightsOf(repo)[0].state };
}

test('done past the bar says so, runs no test and ends the right', (t) => {
  const { id, said, suites, state } = aFix(t, { 'b.js': lines(101) });
  assert.deepEqual(said('work', 'done'), { code: 1, text: 'pilot self-right: over the bar: 101 of 100 lines' });
  assert.deepEqual(suites, []);
  assert.equal(eventsOf(id).at(-1).type, 'over');
  assert.equal(eventsOf(id).at(-1).why, 'over the bar: 101 of 100 lines');
  assert.equal(state(), 'ended');
});

test('the reader reads the committed diff, then passes it or refuses it, once', (t) => {
  const { cwd, said, state } = aFix(t, { 'b.js': 'mended\n' });
  assert.equal(said('review', 'pass').code, 1, 'nothing to read before done');
  assert.equal(said('work', 'done').code, 0);

  fs.writeFileSync(path.join(cwd, '.gitattributes'), '*.js -diff\n');
  fs.writeFileSync(path.join(cwd, 'src/a.js'), 'a later edit\n');
  const { text } = said('review', 'diff');
  assert.match(text, /^\+mended$/m, 'no attribute hides a line of it');
  assert.doesNotMatch(text, /my reasoning|a later edit/, 'the commits alone');
  assert.equal(said('work', 'diff').code, 1, "the fixer's ops are over");
  assert.equal(said('review', 'refuse').code, 1, 'a refusal says why');
  for (const op of [undefined, 'land', 'constructor']) assert.equal(said('review', op).code, 2, String(op));
  assert.equal(said('review', 'pass', 'extra').code, 1);
  assert.equal(state(), 'reading');

  assert.equal(said('review', 'pass').code, 0);
  assert.equal(state(), 'landing');
  assert.equal(said('review', 'refuse', 'changed my mind').code, 1);
});

test('show prints a file as it was before the fix, and only one inside', (t) => {
  const { said } = aFix(t, { 'src/a.js': 'mended\n' });
  said('work', 'done');
  assert.deepEqual(said('review', 'show', 'src/a.js'), { code: 0, text: 'start\n' });
  for (const bad of [[], ['../x'], ['--output=x'], ['a', 'b']]) assert.equal(said('review', 'show', ...bad).code, 1, bad.join(' '));
});

test('a refusal ends the right with its reason', (t) => {
  const { id, said, state } = aFix(t, { 'b.js': 'mended\n' });
  said('work', 'done');
  assert.equal(said('review', 'refuse', 'it only deletes the assertion').code, 0);
  assert.equal(eventsOf(id).at(-1).why, 'it only deletes the assertion');
  assert.equal(state(), 'ended');
});
