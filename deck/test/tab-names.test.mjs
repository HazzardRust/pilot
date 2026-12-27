/**
 * status-line-tabs S4 (spec 6, 7; A2, A9): what the tabs read. One case per row of the slice's naming table, over
 * real folders, since the repository behind a worktree is read off its `.git` file.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { registered } from '../testUtils.mjs';
import { deckChoices, tabsOf } from '../tabs.mjs';
import { tabNames } from '../tab-names.mjs';

/** A scratch folder with the makers of what a tab may stand in: a repository, a worktree of one, a bare folder. */
function scratch(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-names-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const folder = (...parts) => {
    const dir = path.join(root, ...parts);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  };
  const repo = (...parts) => {
    const dir = folder(...parts);
    fs.mkdirSync(path.join(dir, '.git'));
    return dir;
  };
  const tree = (of, ...parts) => {
    const dir = folder(...parts);
    fs.writeFileSync(path.join(dir, '.git'), `gitdir: ${of.replace(/\\/g, '/')}/.git/worktrees/${path.basename(dir)}\n`);
    return dir;
  };
  return { root, folder, repo, tree };
}

test('a tab alone reads its repository, from the main folder or a worktree', (t) => {
  const at = scratch(t);
  const pilot = at.repo('pilot');

  assert.deepEqual(tabNames([pilot]), ['pilot']);
  assert.deepEqual(tabNames([at.tree(pilot, 'pilot-design-x')]), ['pilot']);
  assert.deepEqual(tabNames([]), []);
});

test('a worktree made again after its folder was named reads its repository', (t) => {
  const at = scratch(t);
  const pilot = at.repo('pilot');
  const gone = at.folder('pilot-design-x');
  assert.deepEqual(tabNames([gone]), ['pilot-design-x']);

  at.tree(pilot, 'pilot-design-x');

  assert.deepEqual(tabNames([gone]), ['pilot']);
});

test('two repositories of one name climb until they differ, and no other name grows', (t) => {
  const at = scratch(t);

  assert.deepEqual(tabNames([at.repo('work', 'app'), at.repo('kettle'), at.repo('home', 'app')]), ['work/app', 'kettle', 'home/app']);
  assert.deepEqual(tabNames([at.repo('one', 'src', 'web'), at.repo('two', 'src', 'web')]), ['one/src/web', 'two/src/web']);
});

test('the main folder keeps the plain name, and its worktree is told apart in brackets', (t) => {
  const at = scratch(t);
  const pilot = at.repo('pilot');
  const [x, y] = [at.tree(pilot, 'pilot-design-x'), at.tree(pilot, 'pilot-design-y')];

  assert.deepEqual(tabNames([pilot, x]), ['pilot', 'pilot (design-x)']);
  assert.deepEqual(tabNames([x, y]), ['pilot (design-x)', 'pilot (design-y)'], 'the main folder is not open');
});

test('two worktrees with one folder name read their parents in the brackets', (t) => {
  const at = scratch(t);
  const pilot = at.repo('pilot');

  assert.deepEqual(tabNames([at.tree(pilot, 'a', 'x'), at.tree(pilot, 'b', 'x')]), ['pilot (a/x)', 'pilot (b/x)']);
});

test('a worktree whose short name is another\'s whole one keeps its folder name', (t) => {
  const at = scratch(t);
  const pilot = at.repo('pilot');

  assert.deepEqual(tabNames([at.tree(pilot, 'pilot-x'), at.tree(pilot, 'x')]), ['pilot (pilot-x)', 'pilot (x)']);
});

test('worktrees of two repositories of one name say both', (t) => {
  const at = scratch(t);
  const [work, home] = [at.repo('work', 'app'), at.repo('home', 'app')];

  assert.deepEqual(
    tabNames([work, at.tree(work, 'app-fix'), at.tree(home, 'app-new')]),
    ['work/app', 'work/app (fix)', 'home/app'],
  );
});

test('a folder that is no repository, or is gone, is named by itself', (t) => {
  const at = scratch(t);

  assert.deepEqual(tabNames([at.folder('notes'), path.join(at.root, 'gone')]), ['notes', 'gone']);
  assert.deepEqual(tabNames([path.parse(at.root).root]).map((name) => name !== ''), [true], 'a drive has a name');
});

test('two folders never read the same, a name typed like a bracket or in capitals included', (t) => {
  const at = scratch(t);
  const pilot = at.repo('pilot');
  const names = tabNames([pilot, at.tree(pilot, 'pilot-x'), at.folder('pilot (x)')]);

  assert.equal(new Set(names).size, 3, names.join(' | '));
  assert.deepEqual(tabNames([at.repo('one', 'App'), at.repo('two', 'app')]), ['one/App', 'two/app'], 'the strips draw capitals');
});

test('Create names every folder the deck knows by the same rule, within its own list', (t) => {
  const at = scratch(t);
  const pilot = at.repo('pilot');
  const [open, closed] = [at.tree(pilot, 'pilot-a'), at.tree(pilot, 'pilot-b')];
  const tabs = tabsOf([registered({ repo: open, pid: process.pid, startedAt: '2026-12-24T09:00:00.000Z', feature: 'a feature' })], []);

  assert.equal(tabs[0].name, 'pilot', 'alone on the strip, and never the feature');
  assert.deepEqual(deckChoices(tabs, { [open]: 1, [closed]: 2 }), [
    { repo: open, label: 'pilot (a)' },
    { repo: closed, label: 'pilot (b)' },
  ]);
});
