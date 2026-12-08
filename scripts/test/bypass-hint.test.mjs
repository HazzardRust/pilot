/** bypass-discoverable S1 (spec 2, 5, 6): the bypass hint and its once-told marker. Homes, logs and repos are temp. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { appendRefusal } from '../../deck/classifier-log.mjs';
import { bypassHint, main, recordHint, setBypass } from '../bypass.mjs';
import { aRepo, aTemp, sha, theFile } from './bypass-fixture.mjs';

const NOW = new Date('2026-12-01T12:00:00Z');
const now = () => NOW;
const daysAgo = (n) => () => new Date(NOW.getTime() - n * 24 * 60 * 60 * 1000);

/** Runs `main` with its output captured. */
const runMain = (argv, io) => {
  let out = '';
  let err = '';
  const code = main(argv, { ...io, out: (s) => (out += s), err: (s) => (err += s) });
  return { code, out, err };
};

/** A real git command in `dir` that must succeed. */
const git = (dir, ...args) => {
  const r = spawnSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8', windowsHide: true });
  assert.equal(r.status, 0, r.stderr);
};

test('a never-told repo gets the hint once per pathway', (t) => {
  const home = aTemp(t, 'pilot-hint-home-');
  const logDir = aTemp(t, 'pilot-hint-log-');
  const repo = aRepo(t);

  const first = bypassHint(repo, 'start', { home, logDir });
  assert.match(first, /pilot bypass on/);
  recordHint(repo, 'start', { home });

  assert.equal(bypassHint(repo, 'start', { home, logDir }), null, 'start is told');
  assert.match(bypassHint(repo, 'blocked', { home, logDir }), /pilot bypass on/, 'blocked is its own pathway (A1)');
});

test('a repo that chose gets none: opted in, or ever ran `pilot bypass on` or `off` (A6)', (t) => {
  const home = aTemp(t, 'pilot-hint-home-');
  const logDir = aTemp(t, 'pilot-hint-log-');
  const opted = aRepo(t);
  const off = aRepo(t);
  const on = aRepo(t);
  const io = { home, isTTY: true, env: {} };

  setBypass(opted, true, { home });
  assert.equal(runMain(['off'], { ...io, cwd: off }).code, 0);
  assert.equal(runMain(['on'], { ...io, cwd: on }).code, 0);
  setBypass(on, false, { home });

  for (const [name, repo] of Object.entries({ opted, off, on })) {
    assert.equal(bypassHint(repo, 'start', { home, logDir }), null, `${name} at start`);
    assert.equal(bypassHint(repo, 'blocked', { home, logDir }), null, `${name} at blocked`);
  }
});

test('a worktree of an opted-in repo gets none; an unreadable marker gives none and is left alone (L4)', (t) => {
  const home = aTemp(t, 'pilot-hint-home-');
  const logDir = aTemp(t, 'pilot-hint-log-');
  const repo = aRepo(t);
  const tree = path.join(aTemp(t, 'pilot-hint-tree-'), 'wt');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'root');
  git(repo, 'worktree', 'add', '-q', tree);
  setBypass(repo, true, { home });
  assert.equal(bypassHint(tree, 'start', { home, logDir }), null, 'opted in at the main checkout');

  const torn = aTemp(t, 'pilot-hint-home-');
  const marker = path.join(torn, '.claude', 'pilot', 'bypass-told.json');
  fs.mkdirSync(path.dirname(marker), { recursive: true });
  fs.writeFileSync(marker, '{ torn');
  assert.equal(bypassHint(repo, 'start', { home: torn, logDir }), null);
  recordHint(repo, 'start', { home: torn });
  assert.equal(fs.readFileSync(marker, 'utf8'), '{ torn');
});

test("the count is this repo's: 30 days, its own rows, no number at 0", (t) => {
  const home = aTemp(t, 'pilot-hint-home-');
  const logDir = aTemp(t, 'pilot-hint-log-');
  const empty = aTemp(t, 'pilot-hint-log-');
  const repo = aRepo(t);
  const other = aRepo(t);
  const deny = (where, when) => appendRefusal({ repo: where, verdict: 'refused' }, { dir: logDir, now: when });

  deny(repo, daysAgo(1));
  deny(path.join(repo, 'sub'), daysAgo(2));
  appendRefusal({ repo, verdict: 'no-verdict' }, { dir: logDir, now: daysAgo(29) });
  deny(repo, daysAgo(31));
  deny(other, daysAgo(1));
  deny(other, daysAgo(3));

  assert.match(bypassHint(repo, 'start', { home, logDir, now }), /Auto mode stopped 3 calls here in 30 days\.$/);
  const none = bypassHint(repo, 'start', { home, logDir: empty, now });
  assert.match(none, /pilot bypass on/);
  assert.doesNotMatch(none, /\d/, 'no number when the log holds none');
});

test('the hint never says bypassed', (t) => {
  const home = aTemp(t, 'pilot-hint-home-');
  const logDir = aTemp(t, 'pilot-hint-log-');
  const repo = aRepo(t);

  const plain = bypassHint(repo, 'start', { home, logDir, now });
  appendRefusal({ repo, verdict: 'refused' }, { dir: logDir, now: daysAgo(1) });
  const counted = bypassHint(repo, 'blocked', { home, logDir, now });

  assert.match(counted, /stopped 1 call here/);
  for (const line of [plain, counted]) {
    assert.match(line, /typed by you in a terminal/);
    assert.match(line, /deny and ask rules still bind/);
    assert.doesNotMatch(line, /bypassed/);
  }
});

test('the guard is unchanged, and `hint` writes only the marker', (t) => {
  const home = aTemp(t, 'pilot-hint-home-');
  const repo = aRepo(t);
  const other = aRepo(t);
  setBypass(other, true, { home });
  const before = sha(theFile(home));

  const noTTY = runMain(['on'], { cwd: repo, home, isTTY: false, env: {} });
  const inClaude = runMain(['on'], { cwd: repo, home, isTTY: true, env: { CLAUDECODE: '' } });
  const told = runMain(['hint', 'start'], { cwd: repo, home, isTTY: false, env: {} });
  const again = runMain(['hint', 'start'], { cwd: repo, home, isTTY: false, env: {} });
  const bad = runMain(['hint', 'sideways'], { cwd: repo, home, isTTY: false, env: {} });

  assert.equal(noTTY.code, 2);
  assert.equal(inClaude.code, 2);
  assert.equal(told.code, 0);
  assert.match(told.out, /^pilot bypass on, .*\n$/);
  assert.deepEqual([again.code, again.out], [0, ''], 'told once');
  assert.equal(bad.code, 2);
  assert.equal(sha(theFile(home)), before, 'bypass.json byte-identical');
  assert.equal(bypassHint(repo, 'start', { home }), null, 'a refused `on` marked nothing; the `hint` did');
});

test('worktrees share one mark, and one count', (t) => {
  const logDir = aTemp(t, 'pilot-hint-log-');
  const repo = aRepo(t);
  const tree = path.join(aTemp(t, 'pilot-hint-tree-'), 'wt');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'root');
  git(repo, 'worktree', 'add', '-q', tree);

  const atMain = aTemp(t, 'pilot-hint-home-');
  recordHint(repo, 'start', { home: atMain });
  assert.equal(bypassHint(tree, 'start', { home: atMain, logDir }), null, 'told at the main checkout, silent in its worktree');

  const atTree = aTemp(t, 'pilot-hint-home-');
  recordHint(path.join(tree), 'start', { home: atTree });
  assert.equal(bypassHint(repo, 'start', { home: atTree, logDir }), null, 'told in a worktree, silent at the main checkout');
  const { repos } = JSON.parse(fs.readFileSync(path.join(atTree, '.claude', 'pilot', 'bypass-told.json'), 'utf8'));
  assert.equal(repos.length, 1);

  appendRefusal({ repo: tree, verdict: 'refused' }, { dir: logDir, now: daysAgo(1) });
  assert.match(bypassHint(repo, 'blocked', { home: atTree, logDir, now }), /stopped 1 call here/, "a worktree's stop is the repository's");
});
