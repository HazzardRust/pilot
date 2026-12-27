// S8 of private-run-files, behaviour 6: the suite needs no committed plan. Apart from plan-move.test.mjs, since
// this one reads the whole tree and so runs with every slice (TREE_TESTS).
import './lib/fake-home.mjs';
import { gitFixture } from './lib/git-fixture.mjs';

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { movePlans } from '../plan-move.mjs';

delete process.env.PILOT_DECK_DIR; // the store is the fake home's
const PILOT = 'me-pilot';
process.env.PILOT_BRANCH = PILOT; // the gate names another
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, maxBuffer: 64 * 1024 * 1024 }).trim();

test('the suite needs no committed plan', (t) => {
  const names = git(ROOT, 'ls-files', '-z', '-co', '--exclude-standard').split('\0').filter((name) => name && fs.existsSync(path.join(ROOT, name)));
  const design = (name) => name.startsWith('docs/design/');
  const files = Object.fromEntries(names.filter((name) => !design(name)).map((name) => [name, fs.readFileSync(path.join(ROOT, name))]));
  const repo = gitFixture(t, 'tree', (dir) => {
    git(dir, 'init', '-q', '-b', PILOT);
    for (const [name, bytes] of Object.entries({ ...files, 'docs/design/done/architecture.md': 'the last one here' })) {
      fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      fs.writeFileSync(path.join(dir, name), bytes);
    }
    git(dir, 'add', '.');
    git(dir, 'commit', '-q', '-m', 'files');
    git(dir, 'config', 'pilot.remote', 'none');
    return dir;
  });
  const { branch } = movePlans({ repo, deck: () => ({ items: [], records: [] }), host: null });
  git(repo, 'checkout', '-q', branch);
  assert.ok(!fs.existsSync(path.join(repo, 'docs', 'design')));
  fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(repo, 'node_modules'), 'junction');
  t.after(() => fs.rmSync(path.join(repo, 'node_modules'), { force: true, recursive: false }));
  const { NODE_TEST_CONTEXT: _, ...env } = process.env;
  const run = spawnSync(process.execPath, ['--test', 'deck/test/scratch-seed.test.mjs', 'deck/test/gate2-edge-rows.test.mjs', 'scripts/test/edge-cases.test.mjs', 'scripts/test/vocabulary-guard.test.mjs'], { cwd: repo, env, encoding: 'utf8', windowsHide: true });
  assert.equal(run.status, 0, run.stdout.slice(-4000) + run.stderr.slice(-1000));
  assert.match(run.stdout, /pass [1-9]/);
});
