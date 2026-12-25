/**
 * Lander spec 7, L10: the deck's run record is committed on `feat/<slug>` before the landing,
 * so the one merge on `pilot` carries it in its second parent's tree, and that commit is read for
 * personal text before it is pushed (landing-fixes spec 16). Scratch bare origin, `gh` faked.
 */

import { gitFixture } from './lib/git-fixture.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { githubHost } from '../../deck/host-github.mjs';
import { greenChecks, mainSays } from './lib/land-repos.mjs';
import { seed } from './lib/seed.mjs';

const { land } = await import('../land.mjs');

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const host = githubHost(greenChecks((args) => (args[1] === 'list' ? '[]' : '')));
const record = '{"slug":"a","next":"land"}\n';

/** Origin and a clone on `feat/a`; `ahead`, main holds a commit pilot lacks, so the main step pushes pilot. */
function repos(t, { ahead = false } = {}) {
  return gitFixture(t, `land-record:repos:${ahead}`, (dir) => {
    const { origin } = seed(dir, [
      { branch: 'main', files: { 'shared.txt': 'one\n' }, message: 'main' },
      { branch: 'feat/a', files: { 'a.mjs': 'export const a = 1;\n' }, message: 'feat a' },
      ...(ahead ? [{ branch: 'pilot', from: 'main', files: { 'p.txt': 'p\n' }, message: 'pilot' }, { branch: 'main', files: { 'm.txt': 'm\n' }, message: 'main moves' }] : []),
    ], ahead ? {} : { pilot: 'main' });
    const work = path.join(dir, 'work');
    git(dir, 'clone', '-q', '-b', 'feat/a', origin, work);
    // `git config pilot.test`, one git fewer: the value quoted, since `;` starts a config comment.
    fs.appendFileSync(path.join(work, '.git', 'config'), `[pilot]\n\ttest = ${JSON.stringify(`node -e "console.log('ℹ pass 1'); console.log('ℹ fail 0')"`)}\n`);
    return { origin, work };
  });
}

function writeRecord(work) {
  fs.mkdirSync(path.join(work, 'docs', 'design', 'a'), { recursive: true });
  fs.writeFileSync(path.join(work, 'docs', 'design', 'a', 'run.json'), record);
}

test('the landing merge carries the run record', (t) => {
  const { origin, work } = repos(t);
  const before = git(origin, 'rev-list', '--first-parent', '--count', 'pilot');
  writeRecord(work);

  land({ cwd: work, git: (args) => git(work, ...args), host, test: 'node -e "0"' });

  assert.equal(git(origin, 'show', 'pilot^2:docs/design/a/run.json') + '\n', record);
  assert.equal(Number(git(origin, 'rev-list', '--first-parent', '--count', 'pilot')), Number(before) + 1, 'one merge, no second commit');
});

test('personal text a commit hook adds to the record commit is not pushed, main already merged', (t) => {
  const { origin, work } = repos(t, { ahead: true });
  const feat = git(origin, 'rev-parse', 'feat/a');
  writeRecord(work);
  // On the record commit alone: the main step's merge runs the same hook.
  const hook = `#!/bin/sh\nread -r subject < "$1"\ncase "$subject" in *'run record') echo "from ${['C:', 'Users', 'marwick', 'notes'].join('/')}" >> "$1";; esac\n`;
  fs.writeFileSync(path.join(work, '.git', 'hooks', 'commit-msg'), hook, { mode: 0o755 });

  const { code, out } = mainSays([], { cwd: work, git: (args) => git(work, ...args), host, test: 'node -e "0"' });

  assert.equal(code, 1, out);
  const made = git(work, 'rev-parse', 'HEAD');
  assert.match(out, /^synced pilot [0-9a-f]{7} .*\nNOT landed: personal text in what it pushes: commit [0-9a-f]{8}:\d+ user folder.*; feat\/a not pushed\n$/);
  assert.ok(out.includes(`commit ${made.slice(0, 8)}:`), 'the record commit is named');
  assert.equal(git(origin, 'rev-parse', 'feat/a'), feat);
  assert.equal(git(origin, 'log', '-1', '--format=%s', 'pilot^2'), 'main moves', 'pilot holds main and nothing of the feature');
  assert.throws(() => git(origin, 'cat-file', '-e', made), 'the commit never reached origin');
});
