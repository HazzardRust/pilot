/**
 * `pilot sync` resumes the worktree an earlier conflict kept for the lander (lander S3):
 * a committed resolution is tested and pushed, a merge still open is refused and kept.
 */

import { gitFixture } from './lib/git-fixture.mjs';
import { seed } from './lib/seed.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const { resume, sync } = await import('../sync.mjs');
const { runRecordOnly } = await import('../checks.mjs');

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const passing = `node -e "console.log('ℹ pass 3'); console.log('ℹ fail 0')"`;

/** Origin with pilot and main each changing main's shared.txt their own way; `work` clones it. */
function build(dir) {
  const { origin, sha } = seed(dir, [
    { branch: 'main', files: { 'shared.txt': 'one\n' }, message: 'main' },
    { branch: 'pilot', files: { 'shared.txt': 'pilot\n' }, message: 'pilot' },
    { branch: 'main', files: { 'shared.txt': 'main\n' }, message: 'main again' },
  ]);
  const work = path.join(dir, 'work');
  git(dir, 'clone', '-q', origin, work);
  return { origin, work, sha, gitIn: (args) => git(work, ...args) };
}

/** A conflicted sync, leaving the kept worktree `dir` mid-merge. */
function conflicted(t) {
  const fx = gitFixture(t, 'sync-resume:repos', build);
  const dir = path.join(path.dirname(fx.work), `${path.basename(fx.work)}-sync`).replaceAll(path.sep, '/'); // git's spelling
  assert.throws(() => sync({ cwd: fx.work, git: fx.gitIn, test: passing }), (err) => err.exitCode === 3);
  return { ...fx, dir };
}

test('a committed resolution in the sync worktree is tested and pushed', (t) => {
  const { origin, work, sha, gitIn, dir } = conflicted(t);
  fs.writeFileSync(path.join(dir, 'shared.txt'), 'resolved\n');
  git(dir, 'add', 'shared.txt');
  git(dir, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--no-edit');
  const resolution = git(dir, 'rev-parse', 'HEAD');

  const result = sync({ cwd: work, git: gitIn, test: passing });

  assert.equal(result.line, `synced pilot ${resolution.slice(0, 7)} (main@${sha.main.slice(0, 7)}): 3 pass, 0 fail`);
  assert.equal(git(origin, 'rev-parse', 'pilot'), resolution);
  assert.equal(fs.existsSync(dir), false, 'the worktree is removed');
});

test('sync is unchanged', (t) => {
  const { origin, work, sha, gitIn, dir } = conflicted(t);
  fs.writeFileSync(path.join(dir, 'shared.txt'), 'resolved\n');
  git(dir, 'add', 'shared.txt');
  git(dir, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--no-edit');
  // Main moves by a run record only: sync passes no `stale`, so the resolution of the older main is discarded (land-again-kept L5).
  git(work, 'checkout', '-q', '-B', 'moving', 'origin/main');
  fs.mkdirSync(path.join(work, 'docs/design/x'), { recursive: true });
  fs.writeFileSync(path.join(work, 'docs/design/x/run.json'), '{}\n');
  git(work, 'add', 'docs/design/x/run.json');
  git(work, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'chore(x): run record');
  git(work, 'push', '-q', 'origin', 'HEAD:main');
  const moved = git(work, 'rev-parse', 'HEAD');

  assert.throws(() => sync({ cwd: work, git: gitIn, test: passing }), (err) => err.exitCode === 3);
  assert.equal(git(dir, 'rev-parse', 'HEAD'), sha.pilot, 'the resolution is discarded and the merge begun again on pilot');
  assert.equal(git(dir, 'rev-parse', 'MERGE_HEAD'), moved, "main's new tip is what is merged");
  assert.equal(git(origin, 'rev-parse', 'pilot'), sha.pilot, 'pilot unchanged');
});

/**
 * A resolution of a merged feature, kept at `dir`: M merges the feature X onto pilot's P1, which added brought.txt,
 * and the resolution merges M onto pilot's P2. `resumeOn(source)` resumes it with the landing's real `stale`.
 */
function mergedFeature(t) {
  const { origin, sha } = gitFixture(t, 'sync-resume:merged-feature', (dir) => seed(dir, [
    { branch: 'pilot', files: { 'a.txt': 'a\n' }, message: 'P0' },
    { branch: 'feat', from: 'pilot', files: { 'x.txt': 'x\n' }, message: 'X' },
    { branch: 'recorded', from: 'feat', files: { 'docs/design/s/run.json': '{}\n' }, message: 'X with the run record' },
    { branch: 'pilot', files: { 'brought.txt': 'b\n' }, message: 'P1' },
    { branch: 'm', from: 'pilot', merge: ['feat'], files: {}, message: 'M' },
    { branch: 'm-recorded', from: 'm', files: { 'docs/design/s/run.json': '{}\n' }, message: 'M with the run record' },
    { branch: 'pilot', files: { 'p2.txt': 'p2\n' }, message: 'P2' },
    { branch: 'res', from: 'pilot', merge: ['m'], files: {}, message: 'resolution' },
  ]));
  const dir = path.join(path.dirname(origin), 'kept').replaceAll(path.sep, '/');
  git(origin, 'worktree', 'add', '-q', '--detach', dir, sha.res);
  const err = (message) => new Error(message);
  const resumeOn = (source) => resume({ cwd: origin, dir, pilotTip: sha.pilot, source, message: 'land', side: 'theirs', refuse: err, conflict: err, stale: (from) => runRecordOnly((args) => git(origin, ...args), from, source, 's') });
  return { origin, sha, dir, resumeOn };
}

test("a merged feature's deleted path is not kept", (t) => {
  const { origin, sha, dir, resumeOn } = mergedFeature(t);
  // The feature then deletes brought.txt and writes its run record: X's tree plus the record, on top of M.
  const source = git(origin, 'commit-tree', `${sha.recorded}^{tree}`, '-p', sha.m, '-m', 'drop brought.txt, run record');

  const resumed = resumeOn(source);

  assert.equal(resumed, false, 'source moved past M by more than the run record, so the resolution is not resumed');
  assert.equal(fs.existsSync(dir), false, 'the worktree is removed, so the landing merges source again');
});

test('a merged feature moved by its run record alone is resumed', (t) => {
  const { sha, dir, resumeOn } = mergedFeature(t);

  const resumed = resumeOn(sha['m-recorded']);

  assert.equal(resumed, true, 'source moved past M by the run record only');
  assert.equal(git(dir, 'rev-parse', 'HEAD^1'), sha.pilot, 'still on pilot');
  assert.equal(git(dir, 'rev-parse', 'HEAD^2'), sha['m-recorded'], 're-parented onto source');
  assert.equal(git(dir, 'show', 'HEAD:docs/design/s/run.json'), '{}', "the run record is source's");
  assert.equal(git(dir, 'show', 'HEAD:brought.txt'), 'b', "pilot's path stays");
});

test('a sync worktree still mid-merge is refused and kept', (t) => {
  const { origin, work, sha, gitIn, dir } = conflicted(t);
  const pilotTip = sha.pilot;

  assert.throws(
    () => sync({ cwd: work, git: gitIn, test: passing }),
    (err) => err.exitCode === 3 && err.message.includes(`finish and commit the resolution in ${dir}`),
  );
  assert.ok(fs.existsSync(dir), 'kept');
  assert.equal(git(origin, 'rev-parse', 'pilot'), pilotTip);
});
