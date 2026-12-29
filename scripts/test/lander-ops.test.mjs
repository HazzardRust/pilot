// `pilot lander <gate2> <op>` (standing-lander S3, spec 8, L10, A3): the lander's git runs only in the kept worktree
// the deck names, every other verb is refused, and prune is its own run's. The fixture seam first (git identity).
import { gitFixture } from './lib/git-fixture.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { main } from '../lander.mjs';

const ID = 'itm_0123456789ab';
const TICKET = 'itm_ba9876543210';

/** A repository and a real linked worktree of it, as `git worktree add` writes one. */
const fixture = (t) => gitFixture(t, 'lander-ops', (dir) => {
  const repo = path.join(dir, 'repo');
  const kept = path.join(dir, 'repo-land-feature');
  fs.mkdirSync(repo);
  const git = (...args) => execFileSync('git', args, { cwd: repo, stdio: 'pipe' });
  git('init', '-q', '-b', 'main');
  git('commit', '-q', '--allow-empty', '-m', 'root');
  git('worktree', 'add', '-q', '-b', 'land', kept);
  return { repo, kept };
});

/** A gate2 as the deck holds it after an exit 3: refused, with the kept worktree on `landing.conflict.dir`. */
const gate2 = (repo, dir) => ({
  id: ID, kind: 'gate2', repo, ticket: TICKET,
  landing: { state: 'refused', ...(dir === undefined ? {} : { conflict: { dir, at: '2026-12-14T00:00:00.000Z' } }) },
});

/** `main` with the deck read and every process start stubbed: the starts are recorded, never run. */
function call(argv, { item, slug = 'feature' } = {}) {
  const runs = [];
  const lines = [];
  const code = main(argv, {
    gate2: (id) => (item && id === item.id ? item : undefined),
    slugOf: () => slug,
    run: (file, args, options) => {
      runs.push({ file, args, cwd: options.cwd });
      return 0;
    },
    err: (line) => lines.push(line),
  });
  return { code, runs, lines };
}

test('status runs git with cwd the kept worktree the deck names', (t) => {
  const { repo, kept } = fixture(t);
  const { code, runs } = call([ID, 'status'], { item: gate2(repo, kept) });
  assert.equal(code, 0);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].file, 'git');
  assert.deepEqual(runs[0].args, ['--no-pager', 'status']);
  assert.equal(runs[0].cwd, kept);
});

test('a gate2 with no kept worktree is refused with exit 1 and runs nothing', (t) => {
  const { repo } = fixture(t);
  const none = call([ID, 'status'], { item: gate2(repo, undefined) });
  assert.equal(none.code, 1);
  assert.deepEqual(none.runs, []);
  // The checkout itself is no kept worktree either.
  const checkout = call([ID, 'status'], { item: gate2(repo, repo) });
  assert.equal(checkout.code, 1);
  assert.deepEqual(checkout.runs, []);
});

test('an id the deck does not hold exits 2 and runs nothing', (t) => {
  const { repo, kept } = fixture(t);
  const unknown = call(['itm_ffffffffffff', 'status'], { item: gate2(repo, kept) });
  assert.equal(unknown.code, 2);
  assert.deepEqual(unknown.runs, []);
  const malformed = call(['../x', 'status'], { item: gate2(repo, kept) });
  assert.equal(malformed.code, 2);
  assert.deepEqual(malformed.runs, []);
});

test('add refuses a path that leaves the kept worktree, relative or absolute, and runs nothing', (t) => {
  const { repo, kept } = fixture(t);
  const item = gate2(repo, kept);
  for (const outside of ['../x', path.join(repo, 'x'), '-A', 'sub/../../x']) {
    const { code, runs } = call([ID, 'add', 'ok.txt', outside], { item });
    assert.equal(code, 1, `add ${outside}`);
    assert.deepEqual(runs, [], `add ${outside}`);
  }
});

test('add stages paths inside the kept worktree, after an end of options', (t) => {
  const { repo, kept } = fixture(t);
  const { code, runs } = call([ID, 'add', 'a.txt', path.join(kept, 'dir', 'b.txt')], { item: gate2(repo, kept) });
  assert.equal(code, 0);
  assert.deepEqual(runs, [{ file: 'git', args: ['--no-pager', '--literal-pathspecs', 'add', '--', 'a.txt', path.join('dir', 'b.txt')], cwd: kept }]);
});

test('a verb outside the list, push among them, exits 1 and runs nothing', (t) => {
  const { repo, kept } = fixture(t);
  for (const verb of ['push', 'checkout', 'reset', undefined]) {
    const { code, runs } = call(verb === undefined ? [ID] : [ID, verb, 'origin'], { item: gate2(repo, kept) });
    assert.equal(code, 1, `verb ${verb}`);
    assert.deepEqual(runs, [], `verb ${verb}`);
  }
});

test('a listed verb given arguments it does not take is refused', (t) => {
  const { repo, kept } = fixture(t);
  for (const argv of [[ID, 'commit', '--amend'], [ID, 'show', '--output=x'], [ID, 'diff', '--output=../x']]) {
    const { code, runs } = call(argv, { item: gate2(repo, kept) });
    assert.equal(code, 1, argv.join(' '));
    assert.deepEqual(runs, [], argv.join(' '));
  }
});

test('show takes one revision after an end of options', (t) => {
  const { repo, kept } = fixture(t);
  const { code, runs } = call([ID, 'show', 'HEAD~1:a.txt'], { item: gate2(repo, kept) });
  assert.equal(code, 0);
  assert.deepEqual(runs[0].args.slice(-2), ['--end-of-options', 'HEAD~1:a.txt']);
  assert.equal(runs[0].cwd, kept);
});

test('prune prunes the gate2 run by its own slug, never one named on argv', (t) => {
  const { repo } = fixture(t);
  // A landed gate2 keeps no worktree: prune runs from the repository the gate2 names.
  const item = { id: ID, kind: 'gate2', repo, ticket: TICKET, landing: { state: 'landed', sha: 'abc1234' } };
  const { code, runs } = call([ID, 'prune'], { item, slug: 'standing-lander' });
  assert.equal(code, 0);
  assert.equal(runs.length, 1);
  assert.deepEqual(runs[0].args.slice(-5), ['prune', '--run', 'standing-lander', '--repo', repo]);
  assert.equal(runs[0].cwd, repo);
  const named = call([ID, 'prune', '--run', 'other-run'], { item, slug: 'standing-lander' });
  assert.equal(named.code, 1);
  assert.deepEqual(named.runs, []);
});

test('prune with no run record for the gate2 ticket is refused', (t) => {
  const { repo } = fixture(t);
  const item = { id: ID, kind: 'gate2', repo, ticket: TICKET, landing: { state: 'landed' } };
  const { code, runs } = call([ID, 'prune'], { item, slug: null });
  assert.equal(code, 1);
  assert.deepEqual(runs, []);
});

test('commit and gate run their fixed commands in the kept worktree', (t) => {
  const { repo, kept } = fixture(t);
  const item = gate2(repo, kept);
  const commit = call([ID, 'commit'], { item });
  assert.deepEqual(commit.runs, [{ file: 'git', args: ['--no-pager', 'commit', '--no-edit'], cwd: kept }]);
  const gate = call([ID, 'gate'], { item });
  assert.deepEqual(gate.runs[0].args.slice(-5), ['test', '--as', 'lander', '--since', 'HEAD^1']);
  assert.equal(gate.runs[0].cwd, kept);
});

/** `gate` in `kept`, its installs and its starts recorded in one list, in order; `install` may throw. */
function gateIn(repo, kept, install = () => {}) {
  const steps = [];
  const lines = [];
  const code = main([ID, 'gate'], {
    gate2: () => gate2(repo, kept), slugOf: () => 'feature', env: { PATH: '/bin', GIT_DIR: '/x/.git' }, err: (line) => lines.push(line),
    install: (cwd, options) => {
      steps.push({ step: 'install', cwd, env: options.env });
      install();
    },
    run: (file, args, options) => {
      steps.push({ step: args[1], cwd: options.cwd, env: options.env });
      return 0;
    },
  });
  return { code, steps, lines };
}

test('the gate installs first, in the kept folder, under the environment its tests get', (t) => {
  const { repo, kept } = fixture(t);
  fs.writeFileSync(path.join(kept, 'package.json'), '{"dependencies":{"a":"1"}}');
  const { code, steps } = gateIn(repo, kept);
  assert.equal(code, 0);
  const env = { PATH: '/bin' };
  assert.deepEqual(steps, [{ step: 'install', cwd: kept, env }, { step: 'test', cwd: kept, env }]);
});

test('a failed install starts no tests, and says its reason', (t) => {
  const { repo, kept } = fixture(t);
  fs.writeFileSync(path.join(kept, 'package.json'), '{"dependencies":{"a":"1"}}');
  const { code, steps, lines } = gateIn(repo, kept, () => {
    throw new Error('npm ci exited 1: out of step');
  });
  assert.equal(code, 1);
  assert.deepEqual(steps.map(({ step }) => step), ['install']);
  assert.deepEqual(lines, ['pilot lander: the install failed (npm ci exited 1: out of step)']);
});

test('no package.json, no install', (t) => {
  const { repo, kept } = fixture(t);
  const { code, steps } = gateIn(repo, kept);
  assert.equal(code, 0);
  assert.deepEqual(steps.map(({ step }) => step), ['test']);
});

test('git config, helper and repository variables never reach the child, and identity does', (t) => {
  const { repo, kept } = fixture(t);
  const env = {
    PATH: '/bin', GIT_CONFIG_GLOBAL: '/x/hooks.gitconfig', GIT_CONFIG_SYSTEM: '/x/sys', GIT_CONFIG_NOSYSTEM: '1',
    GIT_EXEC_PATH: '/x/libexec', GIT_DIR: '/x/.git', git_config_parameters: "'core.hooksPath=/x'",
    GIT_AUTHOR_NAME: 'a', GIT_AUTHOR_EMAIL: 'a@example.com', GIT_COMMITTER_NAME: 'c', GIT_COMMITTER_EMAIL: 'c@example.com',
  };
  for (const op of ['commit', 'gate']) {
    let seen;
    const code = main([ID, op], {
      gate2: () => gate2(repo, kept), slugOf: () => 'feature', env, err: () => {},
      run: (file, args, options) => {
        seen = options.env;
        return 0;
      },
    });
    assert.equal(code, 0, op);
    assert.deepEqual(seen, {
      PATH: '/bin', GIT_AUTHOR_NAME: 'a', GIT_AUTHOR_EMAIL: 'a@example.com', GIT_COMMITTER_NAME: 'c', GIT_COMMITTER_EMAIL: 'c@example.com',
    }, op);
  }
});

test('a command that fails exits 1', (t) => {
  const { repo, kept } = fixture(t);
  const code = main([ID, 'commit'], {
    gate2: () => gate2(repo, kept), slugOf: () => 'feature', run: () => 128, err: () => {},
  });
  assert.equal(code, 1);
});
