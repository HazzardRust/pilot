/**
 * S5 of fundamentalist-evidence: the principles report the pilot sends on the record is
 * written into the feature worktree as `docs/design/<slug>/principles.md`, beside run.json
 * (spec 3; L5). A pass that did not run writes no file.
 *
 * Every test takes its own store and its own fixture worktree; nothing here touches the home deck.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { tempDeck } from '../testUtils.mjs';

const { registerRun } = await import('../store.mjs');
const { callTool } = await import('../server.mjs');

const SHA = '48882f8f';

/** A repository and one linked worktree of it, as `git worktree add` lays them out. */
function fixture(t) {
  tempDeck(t);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-wt-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const repo = path.join(root, 'repo');
  const worktree = path.join(root, 'repo-feat');
  fs.mkdirSync(path.join(repo, '.git', 'worktrees', 'repo-feat'), { recursive: true });
  fs.mkdirSync(worktree);
  fs.writeFileSync(path.join(worktree, '.git'), `gitdir: ${path.join(repo, '.git', 'worktrees', 'repo-feat')}\n`);
  return { run: registerRun({ repo, pid: process.pid }), worktree };
}

test('the report is written beside run.json', (t) => {
  const { run, worktree } = fixture(t);
  const report = '## Verdicts\n\n| check | result |\n|---|---|\n| diff coverage | 91% |\n\nNo trailing newline, a `$1` and a \\ kept as sent';

  callTool('deck_status', { run: run.id, slug: 'x', artefact: 'docs/design/x/architecture.md', slices: [], worktree, principles: { ran: true, at: SHA, report } });

  const dir = path.join(worktree, 'docs', 'design', 'x');
  assert.equal(fs.readFileSync(path.join(dir, 'principles.md'), 'utf8'), `# Principles review of x at ${SHA}\n\n${report}\n`);
  assert.ok(fs.existsSync(path.join(dir, 'run.json')), 'run.json is written beside it');
});

test('a not-run pass leaves no file, even after an earlier pass wrote one', (t) => {
  const { run, worktree } = fixture(t);

  callTool('deck_status', { run: run.id, slug: 'x', artefact: 'docs/design/x/architecture.md', slices: [], worktree, principles: { ran: true, at: SHA, report: 'an earlier pass' } });
  callTool('deck_status', { run: run.id, slug: 'x', artefact: 'docs/design/x/architecture.md', slices: [], worktree, principles: { ran: false, why: 'the user abandoned step 7' } });

  const dir = path.join(worktree, 'docs', 'design', 'x');
  assert.ok(fs.existsSync(path.join(dir, 'run.json')), 'run.json is still written');
  assert.equal(fs.existsSync(path.join(dir, 'principles.md')), false);
});
