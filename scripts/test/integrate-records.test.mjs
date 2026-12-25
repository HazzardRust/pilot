/**
 * S5 of fundamentalist-evidence: the record commit carries the principles report the deck
 * wrote beside run.json, and nothing else (spec 3; L5).
 */

import './lib/fake-home.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { commitRecords } from '../integrate.mjs';

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

/** A repository on `feat/x` with one commit, a fresh run.json and principles.md, and a stray file. */
function worktree(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-records-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  git(dir, 'init', '-q', '-b', 'feat/x');
  git(dir, 'config', 'user.email', 'test@example.com');
  git(dir, 'config', 'user.name', 'test');
  fs.writeFileSync(path.join(dir, 'README.md'), 'x\n');
  git(dir, 'add', 'README.md');
  git(dir, 'commit', '-q', '-m', 'init');
  const design = path.join(dir, 'docs', 'design', 'x');
  fs.mkdirSync(design, { recursive: true });
  fs.writeFileSync(path.join(design, 'run.json'), '{}\n');
  fs.writeFileSync(path.join(design, 'principles.md'), '# Principles review of x at 48882f8f\n\nclean');
  fs.writeFileSync(path.join(design, 'notes.md'), 'not a record');
  return dir;
}

test('the record commit carries it', (t) => {
  const dir = worktree(t);

  assert.equal(commitRecords(dir, ['Claude-Session: https://example.invalid/s']), true);

  assert.equal(git(dir, 'log', '-1', '--format=%s'), 'chore(x): run record');
  const committed = git(dir, 'show', '--name-only', '--format=', 'HEAD').split('\n').sort();
  assert.deepEqual(committed, ['docs/design/x/principles.md', 'docs/design/x/run.json']);
  assert.equal(git(dir, 'status', '--porcelain'), '?? docs/design/x/notes.md', 'no other file is committed');
});
