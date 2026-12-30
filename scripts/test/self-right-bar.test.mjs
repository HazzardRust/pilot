/**
 * self-right S2 (spec 8; E5, E6): the bar a fix must be inside to go on, counted on real commits, and the ops that
 * record what the command and the second reader said of it.
 */

import '../../deck/test/no-open.mjs';

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { eventsOf, openRight, rightsOf } from '../../deck/rights.mjs';
import { tempDeck } from '../../deck/testUtils.mjs';
import { git as gitAt } from '../pilot-branch.mjs';
import { importsOf } from '../select-tests.mjs';
import { barOf, isProtected } from '../self-right-bar.mjs';
import { main as selfRight } from '../self-right.mjs';

const lines = (count, word = 'x') => `${word}\n`.repeat(count);

/** The file's one repository: every case is a commit of its own on `base`, and every right has a worktree of its own. */
const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-bar-')));
after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }));
const repo = path.join(root, 'repo');
fs.mkdirSync(repo);
const git = (...args) => gitAt(repo, ...args);
git('init', '-q', '-b', 'ann-pilot');
fs.appendFileSync(path.join(repo, '.git', 'config'), '[user]\n\tname = Ann\n\temail = ann@example.com\n[commit]\n\tgpgsign = false\n[core]\n\tautocrlf = false\n');

/** Commit each of `commits`, `{ ref, from, files }`, in one git process; a file that is null is deleted, `{ to }` is a link, and `{ at }` a submodule. */
function importAll(commits) {
  const data = (text) => `data ${Buffer.byteLength(text)}\n${text}\n`;
  const input = commits.map(({ ref, from, files }) => [
    `commit ${ref}\ncommitter Ann <ann@example.com> 0 +0000\n${data('change')}${from === undefined ? '' : `from ${from}\n`}`,
    ...Object.entries(files).map(([name, text]) => (text === null ? `D ${name}\n` : text.sha ? `M 160000 ${text.sha} ${name}\n` : `M ${text.to ? 120000 : 100644} inline ${name}\n${data(text.to ?? text)}`)),
  ].join('')).join('');
  const { status, stderr } = spawnSync('git', ['fast-import', '--quiet'], { cwd: repo, input, encoding: 'utf8', windowsHide: true });
  assert.equal(status, 0, stderr);
}

importAll([{ ref: 'refs/heads/ann-pilot', files: { 'src/a.js': 'start\n', 'hooks/a.js': 'one\n' } }]);
const base = git('rev-parse', 'ann-pilot');

let cases = 0;
/** The bar's answer for each of `changes`, each one commit on `from`. */
function barsFrom(from, ...changes) {
  const commits = changes.map((files) => ({ ref: `refs/heads/case-${cases += 1}`, from, files }));
  importAll(commits);
  return commits.map(({ ref }) => barOf(git, from, ref));
}
const bars = (...changes) => barsFrom(base, ...changes);

const newFiles = (count) => Object.fromEntries(Array.from({ length: count }, (_, i) => [`src/n${i}.js`, 'x\n']));

test('101 lines are refused and 100 taken', () => {
  const over = (why) => ({ ok: false, why: `over the bar: ${why}` });
  assert.deepEqual(bars(
    { 'src/b.js': lines(101) },
    { 'src/b.js': lines(100) },
    { 'src/b.js': lines(100), 'test/b.test.js': lines(60) },
    { 'src/a.js': lines(100) }, // its removed line counts
    newFiles(5),
    newFiles(6),
    { 'test/b.test.js': lines(200) },
    { 'test/b.test.js': lines(201) },
  ), [over('101 of 100 lines'), { ok: true }, { ok: true }, over('101 of 100 lines'), { ok: true }, over('6 of 5 files'), { ok: true }, over('201 of 200 test lines')]);
});

test('an attribute hides no line', (t) => {
  // Git reads attributes from the worktree, where the base's file is.
  const [file, text] = [path.join(repo, '.gitattributes'), '*.js -diff\n'];
  fs.writeFileSync(file, text);
  t.after(() => fs.rmSync(file));
  assert.deepEqual(bars({ 'src/b.js': lines(1000) }), [{ ok: false, why: 'over the bar: src/b.js is binary, so its lines cannot be counted' }]);
});

test('a test is told by its place or its name', () => {
  const tests = ['src/a.test.mjs', 'src/a.spec.ts', 'tests/test_a.py', 'pkg/a_test.go', 'src/__tests__/a.js', 'test_a.py'];
  const code = ['src/latest.js', 'src/contest/a.js', 'src/testUtils.mjs', 'api/v1.spec.yaml'];
  const names = [...tests, ...code];
  const taken = bars(...names.map((name) => ({ [name]: lines(150) })));
  assert.deepEqual(names.filter((_, i) => taken[i].ok), tests);
});

test('a protected path is refused', () => {
  for (const name of [
    '.github/workflows/gate.yml', '.gitlab-ci.yml', 'scripts/gate.mjs', 'package.json', 'hooks/stop-gate.js', 'Hooks/stop-gate.js', '.mcp.json', '.gitattributes', 'apps/web/.gitattributes',
    'settings.json', '.claude/settings.local.json', 'supabase/migrations/1_a.sql', 'scripts/self-right-bar.mjs', 'scripts/test/self-right-bar.test.mjs',
    'agents/pilot-self-right-reader.md', 'deck/rights.mjs', 'deck/right-agents.mjs', 'deck/self-righter.mjs', 'scripts/sync.mjs', 'scripts/checks.mjs', 'scripts/git-view.mjs', 'scripts/worktrees.mjs', 'deck/landing.mjs',
    'scripts/adr-allocate.mjs', 'scripts/release.mjs', 'scripts/plan-home.mjs', 'scripts/run-names.mjs', 'scripts/trailers.mjs', 'deck/store-landers.mjs',
    'bin/pilot.mjs', 'scripts/install-packages.mjs', 'deck/runs.mjs', 'deck/store-dir.mjs', 'deck/session.mjs',
    'CLAUDE.md', 'apps/web/claude.md', '.claude/commands/ship.md', 'apps/web/.claude/rules/a.md', 'agents/pilot-qa.md', 'skills/grilling/SKILL.md', 'rules/orchestration.md',
    'AGENTS.md', 'commands/ship.md', '.claude-plugin/plugin.json', 'scripts/vocabulary.mjs', 'scripts/check-references.mjs', 'scripts/check-provenance.mjs', 'scripts/rune-pin.mjs',
  ]) assert.equal(isProtected(name), true, name);
  for (const name of ['deck/items.mjs', 'src/hooks/useTotal.js', 'src/copyrights.mjs', 'docs/landing.md', 'src/agents/notes.md', 'skills/pilot-ci/check.mjs']) assert.equal(isProtected(name), false, name);

  const refused = { ok: false, why: 'over the bar: hooks/a.js is protected' };
  assert.deepEqual(bars({ 'hooks/a.js': 'two\n' }, { 'hooks/a.js': null, 'src/moved.js': 'one\n' }), [refused, refused], 'an edit of it, and a rename out of it');
});

test('a link the fix adds is refused', () => {
  const over = (why) => ({ ok: false, why: `over the bar: ${why}` });
  const link = (path) => over(`${path} is a link or a submodule, and a fix may not add, change or remove one`);
  const rule = { 'notes/rules/a.md': 'x\n' };
  assert.deepEqual(bars(
    { '.claude': { to: 'notes' }, ...rule },
    { skills: { to: 'notes' }, ...rule },
    { 'skills/a': { to: '../notes' }, ...rule },
    { '.claude/rules': { to: '../notes/rules' }, ...rule },
    rule,
  ), [link('.claude'), link('skills'), link('skills/a'), over('.claude/rules is protected'), { ok: true }]);
});

test('a file the base reaches at a protected path through a link is refused', () => {
  importAll([{ ref: 'refs/heads/linked', from: base, files: {
    '.claude/rules': { to: '../notes/' },
    'CLAUDE.md': { to: 'docs/House.md' },
    'docs/house.md': { to: '../text/house.md' }, // a link to a link
    'src/up': { to: '..' }, // a loop
    'src/out': { to: '/notes' },
    'notes/a.md': 'x\n', 'text/house.md': 'x\n', 'text/other.md': 'x\n', 'notes2/a.md': 'x\n',
  } }]);
  const linked = git('rev-parse', 'linked');
  const reached = (path, as) => ({ ok: false, why: `over the bar: ${path} is protected, as a link makes it ${as}` });
  assert.deepEqual(barsFrom(linked,
    { 'notes/a.md': 'y\n' },
    { 'notes/deep/b.md': 'y\n' },
    { 'text/house.md': 'y\n' },
    { 'CLAUDE.md': null, 'text/house.md': 'y\n' },
    { 'docs/house.md': 'y\n' },
    { 'text/other.md': 'y\n', 'notes2/a.md': 'y\n', 'src/a.js': 'y\n' },
  ), [
    reached('notes/a.md', '.claude/rules/a.md'), reached('notes/deep/b.md', '.claude/rules/deep/b.md'), reached('text/house.md', 'CLAUDE.md'),
    { ok: false, why: 'over the bar: CLAUDE.md is protected' }, { ok: false, why: 'over the bar: docs/house.md is a link or a submodule, and a fix may not add, change or remove one' }, { ok: true },
  ]);
});

test('a submodule the fix changes is refused, whatever its settings say', (t) => {
  // Git reads `.gitmodules` from the worktree, where the fix's own file is.
  const [file, text] = [path.join(repo, '.gitmodules'), '[submodule "a"]\n\tpath = skills/a\n\turl = https://example.com/a\n\tignore = all\n'];
  fs.writeFileSync(file, text);
  t.after(() => fs.rmSync(file));
  assert.deepEqual(bars({ '.gitmodules': text, 'skills/a': { sha: base } }), [{ ok: false, why: 'over the bar: skills/a is a link or a submodule, and a fix may not add, change or remove one' }]);
});

test('a path that may be a second spelling of a protected one is refused', () => {
  const short = (path) => ({ ok: false, why: `over the bar: ${path} may be a Windows short name of another file` });
  assert.deepEqual(bars({ 'CLAUDE~1/rules/a.md': 'x\n' }, { 'MCP~1.JSO': 'x\n' }, { 'src/~a.js': 'x\n' }), [short('CLAUDE~1/rules/a.md'), short('MCP~1.JSO'), { ok: true }]);
  const odd = (path) => ({ ok: false, why: `over the bar: ${JSON.stringify(path)} has a character outside plain ASCII, so it may read as another name` });
  const names = ['skills/a\u2028b/SKILL.md', '.cla\u200cude/a.md', '\u017fkills/a.md', 'deck/se\u00dfion.mjs'];
  assert.deepEqual(bars(...names.map((name) => ({ [name]: 'x\n' }))), names.map(odd));
});

test('links the bar cannot follow to their end are refused', () => {
  const chain = Object.fromEntries(Array.from({ length: 7 }, (_, i) => [`l${i}`, { to: i === 6 ? 'text.md' : `l${i + 1}` }]));
  const ups = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`src/up${i}`, { to: '..' }]));
  importAll([
    { ref: 'refs/heads/chain', from: base, files: { 'CLAUDE.md': { to: 'l0' }, ...chain } },
    { ref: 'refs/heads/back', from: base, files: { alias: { to: 'docs/inner' }, 'CLAUDE.md': { to: 'alias/../house.md' } } },
    { ref: 'refs/heads/ups', from: base, files: ups },
  ]);
  const whys = ['chain', 'back', 'ups'].map((ref) => barsFrom(git('rev-parse', ref), { 'text.md': 'y\n', 'docs/house.md': 'y\n' })[0].why);
  assert.deepEqual(whys, [
    'over the bar: text.md is protected, as a link makes it CLAUDE.md',
    'over the bar: the link CLAUDE.md goes back through a folder, so what it reaches is not known',
    'over the bar: docs/house.md has too many names through links to check',
  ]);
});

test('what judges or lands a fix imports nothing a fix may touch', () => {
  // The scan is not here: it finds a break, and judges and lands nothing.
  const root = fileURLToPath(new URL('../../', import.meta.url));
  for (const name of ['gate', 'land', 'sync', 'checks', 'self-right', 'self-right-bar', 'self-right-land']) {
    const file = path.join(root, 'scripts', `${name}.mjs`);
    const imports = importsOf(fs.readFileSync(file, 'utf8'), `scripts/${name}.mjs`);
    assert.ok(imports.length > 0, name);
    assert.deepEqual(imports.filter((rel) => !isProtected(rel)), [], name);
  }
});

/** A right with its fix agent's edits as given, in a store of its own, and `pilot self-right <…>` run in its worktree. */
function aFix(t, changed) {
  tempDeck(t);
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

test('a commit saved while done is still testing is not dropped', (t) => {
  const { id, cwd, said, state } = aFix(t, { 'b.js': 'mended\n' });
  const errs = [];
  const suite = () => {
    fs.writeFileSync(path.join(cwd, 'c.js'), 'mended too\n');
    return said('work', 'save', 'the other half').code;
  };
  assert.equal(selfRight(['work', 'done'], { cwd, out() {}, err: (line) => errs.push(line), suite }), 1);
  assert.match(errs.join(), /run done again/);
  assert.deepEqual(eventsOf(id).map(({ type }) => type), ['opened', 'saved', 'saved']);
  assert.equal(state(), 'fixing');

  assert.equal(said('work', 'done').code, 0);
  assert.equal(rightsOf(repo)[0].head, eventsOf(id)[2].head, 'the later commit is the one handed on');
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

test('a worktree of any package manager is installed before its tests run', (t) => {
  const { cwd } = aFix(t, { 'b.js': 'mended\n' });
  git('config', 'pilot.install', 'echo done> installed');
  t.after(() => git('config', '--unset', 'pilot.install'));
  selfRight(['work', 'test'], { cwd, out() {}, err() {} });
  assert.ok(fs.existsSync(path.join(cwd, 'installed')));
});

test('one test file runs by the repository\'s own command, and nothing else does', (t) => {
  const { cwd, said } = aFix(t, { 'b.js': 'mended\n' });
  git('config', 'pilot.test-file', 'python -m pytest');
  t.after(() => git('config', '--unset', 'pilot.test-file'));
  const ran = [];
  assert.equal(selfRight(['work', 'test', 'tests/a.py'], { cwd, out() {}, err() {}, run: (...call) => ran.push(call) && 0 }), 0);
  assert.deepEqual(ran, [['python -m pytest "tests/a.py"', [], { cwd, shell: true }]]);
  for (const bad of ['b.js', 'tests/$(x).py']) assert.equal(said('work', 'test', bad).code, 1, bad);
});

test('a refusal ends the right with its reason', (t) => {
  const { id, said, state } = aFix(t, { 'b.js': 'mended\n' });
  said('work', 'done');
  assert.equal(said('review', 'refuse', 'it only deletes the assertion').code, 0);
  assert.equal(eventsOf(id).at(-1).why, 'it only deletes the assertion');
  assert.equal(state(), 'ended');
});
