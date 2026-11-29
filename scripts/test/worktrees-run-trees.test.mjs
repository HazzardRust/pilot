/**
 * Which trees are a run's (prune-run-trees S1; spec 1, 2, 3; L1-L3, A1). `runTrees` names a run's
 * slice trees and also its fix-round (`fix/<slug>-<any>`), re-cut (`design/<slug>-recut`) and untagged
 * fund (`<home>-fund-<slug>`) trees, each with how it was reached; a longer known slug keeps its own
 * trees; `prune --run` gives each of them one line on the landed path and the not-landed one.
 * Every case runs in a scratch clone of a bare origin.
 */

import { gitFixture } from './lib/git-fixture.mjs';
import { seed } from './lib/seed.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const { prune, runTrees } = await import('../worktrees.mjs');

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const BASE = 'origin/main';
const SLUG = 'run';

/**
 * A landed run `run` with one clean tree of each kind, all at the base: the slice `s1`, the fix-round
 * `drift`, the re-cut `recut` and the detached, untagged `work-fund-run`. `feat/run` is merged on
 * origin; the tests pass `landed` themselves, so no local feat ref is made for `landedRun`.
 */
function kindsFixture(root) {
  const { origin } = seed(root, [
    { branch: 'main', files: { 'a.txt': 'a' }, message: 'a.txt' },
    { branch: `feat/${SLUG}`, files: { 'feature.txt': 'feature' }, message: 'feature.txt' },
    { branch: 'main', files: {}, message: `merge feat/${SLUG}`, merge: [`feat/${SLUG}`] },
  ]);
  const work = path.join(root, 'work');
  git(root, 'clone', '-q', origin, work);
  const add = (name, branch) => {
    const dir = path.join(root, name);
    git(work, 'worktree', 'add', '-q', '-b', branch, dir, BASE);
    return dir;
  };
  const trees = {
    s1: add('s1', `slice/${SLUG}-s1`),
    drift: add('drift', `fix/${SLUG}-drift`),
    recut: add('recut', `design/${SLUG}-recut`),
    fund: path.join(root, `work-fund-${SLUG}`),
  };
  git(work, 'worktree', 'add', '-q', '--detach', trees.fund, BASE);
  return { root, work, trees };
}

/**
 * One origin where slugs `x` and `x-y` are each known by a feat branch, and two clones of it: `collision`
 * with one tree on `fix/x-y-drift`, and `recut` with a re-cut tree on `design/x-recut`, whose local ref
 * is a branch like any.
 */
function slugsFixture(root) {
  const { origin } = seed(root, [
    { branch: 'main', files: { 'a.txt': 'a' }, message: 'a.txt' },
    { branch: 'feat/x', files: { 'x.txt': 'x' }, message: 'x.txt' },
    { branch: 'feat/x-y', from: 'main', files: { 'y.txt': 'y' }, message: 'y.txt' },
  ]);
  const clone = (name, branch, tree) => {
    const work = path.join(root, name);
    git(root, 'clone', '-q', origin, work);
    git(work, 'worktree', 'add', '-q', '-b', branch, path.join(root, tree), 'origin/main');
    return work;
  };
  return { collision: clone('work-collision', 'fix/x-y-drift', 'drift'), recut: clone('work-recut', 'design/x-recut', 'recut') };
}

/**
 * A landed run `run` with its trees under the names a piloted run gives them (no-main-cut S5, spec 5):
 * untagged slice trees on `feat/run-s1` and `feat/run-s2` and a fix tree on `feat/run-fix`, all at the
 * base, beside the `feat/run` ref the clone has from origin.
 */
function realFixture(root) {
  const { origin } = seed(root, [
    { branch: 'main', files: { 'a.txt': 'a' }, message: 'a.txt' },
    { branch: `feat/${SLUG}`, files: { 'feature.txt': 'feature' }, message: 'feature.txt' },
    { branch: 'main', files: {}, message: `merge feat/${SLUG}`, merge: [`feat/${SLUG}`] },
  ]);
  const work = path.join(root, 'work');
  git(root, 'clone', '-q', origin, work);
  const trees = {};
  for (const name of ['s1', 's2', 'fix']) {
    trees[name] = path.join(root, `work-${SLUG}-${name}`);
    git(work, 'worktree', 'add', '-q', '-b', `feat/${SLUG}-${name}`, trees[name], BASE);
  }
  return { work, trees };
}

/**
 * The boundaries of S5's rule: beside `feat/run`, untagged trees on near-miss names (`feat/run-s1x`,
 * `feat/run-sx`, `feat/run-fixes`), a tree on `feat/run-s1` tagged to run `other`, and a run `solo-s1`
 * whose own branch `feat/solo-s1` has no `feat/solo` beside it.
 */
function edgesFixture(root) {
  const { origin } = seed(root, [
    { branch: 'main', files: { 'a.txt': 'a' }, message: 'a.txt' },
    { branch: `feat/${SLUG}`, files: { 'feature.txt': 'feature' }, message: 'feature.txt' },
    { branch: 'feat/solo-s1', from: 'main', files: { 'solo.txt': 'solo' }, message: 'solo.txt' },
  ]);
  const work = path.join(root, 'work');
  git(root, 'clone', '-q', origin, work);
  const add = (name, branch) => {
    const dir = path.join(root, name);
    git(work, 'worktree', 'add', '-q', '-b', branch, dir, BASE);
    return dir;
  };
  for (const tail of ['s1x', 'sx', 'fixes']) add(`near-${tail}`, `feat/${SLUG}-${tail}`);
  const tagged = add('tagged', `feat/${SLUG}-s1`);
  fs.writeFileSync(path.join(git(tagged, 'rev-parse', '--absolute-git-dir'), 'pilot-run'), 'other\n');
  git(work, 'worktree', 'add', '-q', path.join(root, 'solo'), 'feat/solo-s1');
  return { work };
}

const kinds = (t) => gitFixture(t, 'worktrees-run-trees:kinds', kindsFixture);
const real = (t) => gitFixture(t, 'worktrees-run-trees:real', realFixture);
const edges = (t) => gitFixture(t, 'worktrees-run-trees:edges', edgesFixture);
const slugs = (t) => gitFixture(t, 'worktrees-run-trees:slugs', slugsFixture);
const base = (p) => path.basename(p);
const sorted = (paths) => paths.map(base).sort();
const lines = ({ removed, kept, failed }) => [...removed, ...kept.map((k) => k.path), ...failed.map((f) => f.path)];
const listed = (work) => git(work, 'worktree', 'list', '--porcelain').split('\n')
  .filter((line) => line.startsWith('worktree ')).map((line) => base(line.slice('worktree '.length)));

test('each kind of run tree is reached', (t) => {
  const { work } = kinds(t);
  const found = Object.fromEntries(runTrees(work, SLUG).map(({ path: p, by }) => [base(p), by]));
  assert.deepEqual(found, { s1: 'branch', drift: 'name', recut: 'name', [`work-fund-${SLUG}`]: 'name' });
});

test('a landed prune removes them all', (t) => {
  const { work, trees } = kinds(t);
  const result = prune(work, BASE, { run: SLUG, landed: true, fetched: true });
  assert.deepEqual(result.failed, []);
  assert.deepEqual(result.kept, []);
  assert.deepEqual(sorted(result.removed), sorted(Object.values(trees)));
  const left = listed(work);
  for (const dir of Object.values(trees)) assert.ok(!left.includes(base(dir)), `${dir} is still registered`);
});

// prune-run-trees S2 (spec 4, A2): ADR 0171's forced removal is for a tree the run owns, not one it guessed.
test('a guessed tree with an untracked file is kept', (t) => {
  const { work, trees } = kinds(t);
  const scratch = path.join(trees.drift, 'scratch.txt');
  fs.writeFileSync(scratch, 'work in progress');
  const dry = prune(work, BASE, { run: SLUG, landed: true, dryRun: true, fetched: true });
  assert.deepEqual(dry.kept.map(({ path: p, state }) => [base(p), state]), [[base(trees.drift), 'dirty']], 'a dry run says what the real one does');
  const result = prune(work, BASE, { run: SLUG, landed: true, fetched: true });
  assert.deepEqual(result.kept.map(({ path: p, state }) => [base(p), state]), [[base(trees.drift), 'dirty']]);
  assert.ok(fs.existsSync(scratch), 'the untracked file is still on disk');
});

test('a tagged tree in the same state still goes', (t) => {
  const { work, trees } = kinds(t);
  fs.writeFileSync(path.join(git(trees.recut, 'rev-parse', '--absolute-git-dir'), 'pilot-run'), `${SLUG}\n`);
  fs.writeFileSync(path.join(trees.recut, 'scratch.txt'), 'work in progress');
  assert.ok(runTrees(work, SLUG).some(({ path: p, by }) => base(p) === base(trees.recut) && by === 'tag'), 'the tag is read');
  const result = prune(work, BASE, { run: SLUG, landed: true, fetched: true });
  assert.ok(result.removed.map(base).includes(base(trees.recut)), 'the tagged tree is removed, its untracked file with it');
  assert.ok(!fs.existsSync(trees.recut));
});

test('every run tree gets one line on both paths', (t) => {
  const { root, work } = kinds(t);
  const land = path.join(root, `work-land-${SLUG}`);
  git(work, 'worktree', 'add', '-q', '--detach', land, BASE);
  const before = runTrees(work, SLUG);
  assert.ok(before.some(({ path: p, by }) => base(p) === base(land) && by === 'land'), 'the land dir is a run tree');
  const notLanded = prune(work, BASE, { run: SLUG, dryRun: true, fetched: true });
  assert.deepEqual(sorted(lines(notLanded)), sorted(before.filter(({ by }) => by !== 'land').map(({ path: p }) => p)));
  // A dry run selects and judges as the real one does; the removal itself is the test above's.
  const landed = prune(work, BASE, { run: SLUG, landed: true, dryRun: true, fetched: true });
  assert.deepEqual(sorted(lines(landed)), sorted(before.map(({ path: p }) => p)));
});

test('the longest known slug wins', (t) => {
  const { collision: work } = slugs(t);
  assert.deepEqual(runTrees(work, 'x'), []);
  assert.deepEqual(runTrees(work, 'x-y').map(({ path: p, by }) => [base(p), by]), [['drift', 'name']]);
});

test('a recut ref is not a known run', (t) => {
  const { recut: work } = slugs(t);
  assert.deepEqual(runTrees(work, 'x').map(({ path: p, by }) => [base(p), by]), [['recut', 'name']]);
});

// no-main-cut S5 (spec 5, F6, L5): the names a piloted run's slices and fix round really carry.
test("the real slice and fix names are the run's", (t) => {
  const { work, trees } = real(t);
  const found = runTrees(work, SLUG).map(({ path: p, by }) => [base(p), by]).sort();
  assert.deepEqual(found, ['fix', 's1', 's2'].map((name) => [base(trees[name]), 'name']));
});

test('a phantom slice slug does not take the tree', (t) => {
  const { work } = real(t);
  assert.deepEqual(runTrees(work, `${SLUG}-s1`), []);
  assert.deepEqual(runTrees(work, `${SLUG}-fix`), []);
  assert.equal(runTrees(work, SLUG).length, 3, `run ${SLUG} keeps all three`);
});

test('a landed prune accounts for every tree', (t) => {
  const { work, trees } = real(t);
  fs.writeFileSync(path.join(trees.s2, 'scratch.txt'), 'work in progress');
  const result = prune(work, BASE, { run: SLUG, landed: true, fetched: true });
  assert.deepEqual(result.failed, []);
  assert.deepEqual(sorted(result.removed), sorted([trees.s1, trees.fix]));
  assert.deepEqual(result.kept.map(({ path: p, state }) => [base(p), state]), [[base(trees.s2), 'dirty']], 'a name-claimed tree with work in it is named, not forced');
  const left = listed(work).filter((name) => name.startsWith(`work-${SLUG}-`));
  assert.deepEqual(left, [base(trees.s2)], 'git worktree list names no tree prune did not print');
});

test("near-miss names and another run's tag are not the run's", (t) => {
  const { work } = edges(t);
  assert.deepEqual(runTrees(work, SLUG), []);
  assert.deepEqual(runTrees(work, 'other').map(({ path: p, by }) => [base(p), by]), [['tagged', 'tag']]);
});

test('a run named like a slice keeps its tree when no parent ref stands', (t) => {
  const { work } = edges(t);
  assert.deepEqual(runTrees(work, 'solo-s1').map(({ path: p, by }) => [base(p), by]), [['solo', 'branch']]);
  assert.deepEqual(runTrees(work, 'solo'), []);
});
