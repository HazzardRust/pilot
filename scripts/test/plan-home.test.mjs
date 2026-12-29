// S1 of private-run-files (spec 1, 2, 8; L1-L6): a run's files are kept and saved in a private folder.
import { FAKE_HOME } from './lib/fake-home.mjs';
import { gitFixture } from './lib/git-fixture.mjs';

import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

import { main, planHome, planRef, savePlan } from '../plan-home.mjs';

delete process.env.PILOT_DECK_DIR; // the store is the fake home's
const MODULE = pathToFileURL(path.resolve(import.meta.dirname, '..', 'plan-home.mjs')).href;
const PLANS = path.join(FAKE_HOME, '.claude', 'pilot', 'plans');

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }).trim();
const put = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

/** An empty repository, and an empty run store for this test. */
function repository(t) {
  fs.rmSync(PLANS, { recursive: true, force: true });
  return gitFixture(t, 'repo', (dir) => {
    git(dir, 'init', '-q', '-b', 'main');
    git(dir, 'commit', '-q', '--allow-empty', '-m', 'root');
    return dir;
  });
}

/** Writes `text` to the run's plan and answers the plan's file. */
function write(repo, slug, text) {
  const file = planHome({ repo, slug }).file('architecture.md');
  put(file, text);
  return file;
}

/** Runs `code` as a module of its own process, with the Interface's functions in scope. */
const program = (code) => ['--input-type=module', '-e', `import fs from 'node:fs'; import { planHome, savePlan } from ${JSON.stringify(MODULE)};\n${code}`];

const run = (code, ...args) => new Promise((resolve) => {
  const child = spawn(process.execPath, [...program(code), ...args], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
  let stderr = '';
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  child.on('close', (code_) => resolve({ code: code_, stderr }));
});

// 24 saves, one at a time, each several gits: more than the gate's 60 s a test on a busy machine.
test('two writers lose nothing', { timeout: 180_000 }, async (t) => {
  const repo = repository(t);
  const writer = `
    const [repo, slug] = process.argv.slice(1);
    const artefact = 'plans/' + slug + '/architecture.md'; // named, so no save looks for an old run: fewer processes
    const home = planHome({ repo, slug, artefact });
    fs.mkdirSync(home.dir, { recursive: true });
    for (let i = 0; i < 6; i += 1) {
      fs.writeFileSync(home.file('architecture.md'), slug + i);
      if (!savePlan({ repo, slug, artefact }).changed) throw new Error('save ' + i + ' saved nothing');
    }`;
  const ended = await Promise.all(['one', 'two', 'three', 'four'].map((slug) => run(writer, repo, slug)));
  assert.deepEqual(ended.map((e) => e.stderr.split('\n').find((line) => line.includes('Error')) ?? e.code), [0, 0, 0, 0]);
  const root = path.dirname(planHome({ repo, slug: 'one' }).dir);
  assert.equal(git(root, 'rev-list', '--count', 'HEAD'), '24');
});

test('a save takes only its own run, and with nothing new answers the version there is', (t) => {
  const repo = repository(t);
  assert.throws(() => savePlan({ repo, slug: 'demo' }), /no files to save/);
  write(repo, 'other', 'half written');
  write(repo, 'demo', 'v1');
  const first = savePlan({ repo, slug: 'demo' });
  assert.match(first.version, /^[0-9a-f]{40}$/);
  assert.equal(first.changed, true);
  assert.equal(git(path.dirname(planHome({ repo, slug: 'demo' }).dir), 'ls-tree', '-r', '--name-only', first.version), 'demo/architecture.md');
  savePlan({ repo, slug: 'other' });
  assert.deepEqual(savePlan({ repo, slug: 'demo' }), { version: first.version, changed: false });
});

// The message is read while the lock is held, so it is where a save is stopped half-way.
test("a dead process's lock is taken over", (t) => {
  const repo = repository(t);
  write(repo, 'demo', 'v1');
  const died = spawnSync(process.execPath, [...program(`
    savePlan({ repo: process.argv[1], slug: 'demo', message: { toString() { process.exit(7); } } });`), repo], { windowsHide: true });
  assert.equal(died.status, 7, String(died.stderr));
  // What a git killed with its save leaves behind.
  const left = path.join(path.dirname(planHome({ repo, slug: 'demo' }).dir), '.git', 'index.lock');
  fs.writeFileSync(left, '');
  fs.utimesSync(left, new Date(0), new Date(0));
  assert.equal(savePlan({ repo, slug: 'demo' }).changed, true);
});

test("a living process's lock is waited for, then named", async (t) => {
  const repo = repository(t);
  write(repo, 'demo', 'v1');
  const holder = spawn(process.execPath, [...program(`
    savePlan({ repo: process.argv[1], slug: 'demo', message: { toString() {
      fs.writeSync(1, 'held');
      fs.readSync(0, Buffer.alloc(1));
      return 'held save';
    } } });`), repo], { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
  const ended = new Promise((resolve) => { holder.on('close', resolve); });
  t.after(() => holder.kill());
  await new Promise((resolve) => { holder.stdout.once('data', resolve); });
  assert.throws(() => savePlan({ repo, slug: 'demo' }, { wait: 200 }), new RegExp(`pid ${holder.pid}\\b`));
  holder.stdin.end('x');
  assert.equal(await ended, 0, 'the holder finishes its save');
  assert.equal(savePlan({ repo, slug: 'demo' }).changed, false, 'and the lock is free again');
});

test('an old run stays where it is', (t) => {
  const repo = repository(t);
  const old = 'docs/design/demo/architecture.md';
  const kind = (more) => planHome({ repo, slug: 'demo', ...more }).kind;
  assert.equal(kind(), 'store');
  assert.equal(kind({ artefact: old }), 'repo');
  assert.equal(planHome({ repo, slug: 'demo', artefact: old }).file('slices/S1.md'), path.join(repo, 'docs', 'design', 'demo', 'slices', 'S1.md'));

  put(path.join(repo, old), 'old');
  assert.equal(kind(), 'repo', 'in the checkout');
  assert.equal(planHome({ repo: path.join(repo, 'docs'), slug: 'demo' }).dir, path.join(repo, 'docs', 'design', 'demo'), 'from a folder inside it');
  assert.equal(kind({ artefact: 'plans/demo/architecture.md' }), 'store', 'a named artefact decides');
  assert.throws(() => savePlan({ repo, slug: 'demo' }), /docs\/design\/demo/, 'and is committed there, not saved');

  git(repo, 'add', old);
  git(repo, 'commit', '-q', '-m', 'plan');
  const planned = git(repo, 'rev-parse', 'HEAD');
  git(repo, 'reset', '-q', '--hard', 'HEAD~1');
  assert.equal(kind(), 'store', 'gone from the checkout, on no branch of the run');
  for (const ref of ['refs/heads/design/demo', 'refs/heads/feat/demo', 'refs/remotes/origin/feat/demo']) {
    git(repo, 'update-ref', ref, planned);
    assert.equal(kind(), 'repo', ref);
    git(repo, 'update-ref', '-d', ref);
  }
  git(repo, 'update-ref', 'refs/heads/feat/demo', 'HEAD');
  assert.equal(kind(), 'store', 'a branch of the run with no plan on it');
});

test('a slug that is not one is refused', (t) => {
  const repo = repository(t);
  for (const slug of ['..', '../x', 'a/b', 'A', '', '.git', undefined]) assert.throws(() => planHome({ repo, slug }), /slug/, String(slug));
  assert.throws(() => planHome({ repo, slug: 'demo' }).file('../other/architecture.md'), /outside/);
});

test('clones, worktrees and a moved repository share a folder', (t) => {
  const repo = repository(t);
  const at = (dir) => planHome({ repo: dir, slug: 'demo' }).dir;
  const none = at(repo);
  assert.ok(none.startsWith(PLANS + path.sep));
  const tree = path.join(repo, 'tree');
  git(repo, 'worktree', 'add', '-q', tree);
  assert.equal(at(tree), none, 'a worktree');

  // Clones: the same address in the forms git takes it, one with a credential.
  const clone = (name, url) => {
    const dir = path.join(repo, name);
    git(repo, 'init', '-q', dir);
    git(dir, 'config', 'remote.origin.url', url);
    return dir;
  };
  const first = clone('first', 'https://someone:s3cret-t0ken@Example.com/Team/App.git');
  const shared = at(first);
  assert.notEqual(shared, none);
  assert.equal(at(clone('second', 'git@example.com:Team/App')), shared, 'a clone by ssh');
  assert.equal(at(clone('third', 'ssh://git@example.com:22/Team/App.git/')), shared, 'a clone by an ssh address');
  assert.notEqual(at(clone('fourth', 'https://example.com/other/App.git')), shared, 'another repository of that name');
  assert.doesNotMatch(`${shared} ${git(first, 'config', '--local', 'pilot.plans')}`, /s3cret|t0ken|someone/);

  const moved = path.join(repo, 'moved');
  fs.renameSync(first, moved);
  git(moved, 'config', 'remote.origin.url', 'https://example.com/elsewhere/app');
  assert.equal(at(moved), shared, 'moved, and its address changed');

  git(moved, 'config', 'pilot.plans', '../../elsewhere');
  assert.throws(() => at(moved), /pilot\.plans/);
});

test('a relative origin never joins two repositories', (t) => {
  const repo = repository(t);
  const at = (name) => {
    const dir = path.join(repo, name, 'app');
    git(repo, 'init', '-q', dir);
    git(dir, 'config', 'remote.origin.url', '../upstream');
    return planHome({ repo: dir, slug: 'demo' }).dir;
  };
  assert.notEqual(at('a'), at('b'));
});

/** Runs `body` under a global git config that also says `text`. */
function withGlobal(text, body) {
  const saved = process.env.GIT_CONFIG_GLOBAL;
  const file = path.join(FAKE_HOME, 'theirs.gitconfig');
  fs.writeFileSync(file, `[include]\n\tpath = ${JSON.stringify(saved)}\n${text}`);
  process.env.GIT_CONFIG_GLOBAL = file;
  try {
    return body();
  } finally {
    process.env.GIT_CONFIG_GLOBAL = saved;
  }
}

test('a plan is never pushed', (t) => {
  const repo = repository(t);
  const hooks = path.join(FAKE_HOME, 'their-hooks');
  fs.mkdirSync(hooks, { recursive: true });
  const bare = path.join(repo, 'bare');
  git(repo, 'init', '-q', '--bare', bare);
  withGlobal(`[core]\n\thooksPath = ${JSON.stringify(hooks)}\n`, () => {
    write(repo, 'demo', 'v1');
    savePlan({ repo, slug: 'demo' });
    const root = path.dirname(planHome({ repo, slug: 'demo' }).dir);
    const push = () => spawnSync('git', ['push', bare, 'HEAD:refs/heads/x'], { cwd: path.join(root, 'demo'), encoding: 'utf8', windowsHide: true });
    assert.equal(push().status, 1);
    assert.match(push().stderr, /private plans are never pushed/);

    git(root, 'remote', 'add', 'away', 'https://someone:s3cret@example.com/x');
    write(repo, 'demo', 'v2');
    assert.throws(() => savePlan({ repo, slug: 'demo' }), (err) => /private plans are never pushed/.test(err.message) && /away/.test(err.message) && !/s3cret/.test(err.message));
    git(root, 'remote', 'remove', 'away');

    git(root, 'config', '--unset-all', 'core.hooksPath');
    assert.equal(savePlan({ repo, slug: 'demo' }).changed, true);
    assert.equal(push().status, 1, 'a save puts a lost setting back');
  });
});

test('a save is byte for byte', (t) => {
  const repo = repository(t);
  const attributes = path.join(FAKE_HOME, 'their-attributes');
  fs.writeFileSync(attributes, '* text=auto\n*.md ident\n');
  const ignore = path.join(FAKE_HOME, 'their-ignore');
  fs.writeFileSync(ignore, '*.log\n');
  const files = { 'architecture.md': 'one\r\ntwo\r\n$Id$\r\n', 'brief.md': 'one\ntwo\n', 'mixed.md': 'one\r\ntwo\n', 'run.log': 'ignored elsewhere\n' };
  withGlobal(`[core]\n\tautocrlf = true\n\tsafecrlf = true\n\tattributesFile = ${JSON.stringify(attributes)}\n\texcludesFile = ${JSON.stringify(ignore)}\n[commit]\n\tgpgsign = true\n[gpg]\n\tprogram = no-such-program\n`, () => {
    const home = planHome({ repo, slug: 'demo' });
    for (const [name, text] of Object.entries(files)) put(home.file(name), text);
    const { version } = savePlan({ repo, slug: 'demo' });
    const { dir, sha, root } = planRef({ repo, plan: { artefact: 'plans/demo/architecture.md', planVersion: version } });
    for (const [name, text] of Object.entries(files)) {
      assert.equal(execFileSync('git', ['cat-file', 'blob', `${sha}:${root}/${name}`], { cwd: dir, encoding: 'utf8', windowsHide: true }), text, name);
    }
  });
});

test('a git repository inside a run folder is refused, by name', (t) => {
  const repo = repository(t);
  const plan = write(repo, 'demo', 'v1');
  const first = savePlan({ repo, slug: 'demo' });
  const nested = path.join(path.dirname(plan), 'notes', 'app');
  put(path.join(nested, 'work.md'), 'kept nowhere else');
  git(nested, 'init', '-q');
  git(nested, 'add', '.');
  git(nested, 'commit', '-q', '-m', 'its own');
  write(repo, 'demo', 'v2');
  const wrong = [];
  const save = (slug) => main(['save', slug], { cwd: repo, log: () => {}, error: (line) => wrong.push(line) });
  assert.equal(save('demo'), 1);
  assert.match(wrong[0], /demo\/notes\/app is a git repository/);
  const root = path.dirname(path.dirname(plan));
  assert.equal(git(root, 'rev-parse', 'HEAD'), first.version, 'nothing is committed');
  assert.equal(git(root, 'diff', '--cached', '--name-only'), '', 'nor left staged');

  write(repo, 'other', 'another run');
  assert.equal(save('other'), 0, wrong[1]);
  fs.rmSync(path.join(nested, '.git'), { recursive: true, force: true });
  assert.equal(save('demo'), 0, wrong[1]);
  assert.equal(git(root, 'show', 'HEAD:demo/notes/app/work.md'), 'kept nowhere else');
});

test('a plan is read at its own folder and commit', (t) => {
  const repo = repository(t);
  const sha = 'a'.repeat(40);
  const planVersion = 'b'.repeat(40);
  assert.deepEqual(planRef({ repo, plan: { artefact: 'docs/design/demo/architecture.md', sha } }), { dir: repo, sha, artefact: 'docs/design/demo/architecture.md', root: 'docs/design/demo' });
  assert.deepEqual(planRef({ repo, plan: { artefact: 'plans/demo/architecture.md', sha, planVersion } }), {
    dir: path.dirname(planHome({ repo, slug: 'demo' }).dir), sha: planVersion, artefact: 'demo/architecture.md', root: 'demo',
  });
  for (const bad of [undefined, '--all', 'HEAD']) {
    assert.throws(() => planRef({ repo, plan: { artefact: 'plans/demo/architecture.md', sha, planVersion: bad } }), /pilot plan save demo/);
  }
  assert.throws(() => planRef({ repo, plan: { artefact: 'plans/../architecture.md', sha, planVersion } }), /slug/);
});

test('pilot plan prints the folder and the version, and says what went wrong', (t) => {
  const repo = repository(t);
  const said = [];
  const wrong = [];
  const plan = (...argv) => main(argv, { cwd: repo, log: (line) => said.push(line), error: (line) => wrong.push(line) });
  assert.equal(plan('dir', 'demo'), 0);
  assert.equal(said[0], planHome({ repo, slug: 'demo' }).dir);
  fs.writeFileSync(path.join(said[0], 'architecture.md'), 'v1'); // the folder is there
  assert.equal(plan('save', 'demo', '-m', 'the first plan'), 0);
  assert.equal(git(path.dirname(said[0]), 'log', '-1', '--format=%H %s'), `${said[1]} the first plan`);
  assert.deepEqual(wrong, []);
  assert.equal(plan('save', 'empty'), 1);
  assert.match(wrong[0], /^pilot plan: .*no files to save/);
  for (const argv of [[], ['dir'], ['save'], ['dir', 'a', 'b'], ['dir', 'demo', '-m', 'x'], ['drop', 'demo'], ['save', 'demo', '-m']]) {
    assert.equal(plan(...argv), 2, argv.join(' '));
  }
  assert.equal(said.length, 2);
});
