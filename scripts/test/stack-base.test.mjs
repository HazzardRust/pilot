/**
 * audit-f14 S3 (spec 4; L5, L6): a feature PR's base is `prBase`'s, worked out from the run record's base on every
 * write. A main-cut record targets the pilot branch (no-main-cut A3); a stacked run targets its lower `feat/<N>`
 * until N's PR reads merged on the host, then the pilot branch, and a later status write leaves that retarget alone.
 * prBase never asks origin for its default branch; the host is a stub answering `reviews` only by its query.
 */

import { gitFixture } from './lib/git-fixture.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { featureBody, syncFeaturePr } from '../feature-pr.mjs';
import { git as gitAt } from '../pilot-branch.mjs';
import { prBase } from '../stack.mjs';

const SLUG = 'demo-b';
const SPEC = ['## 2. Spec', '', '1. B does a thing.', ''].join('\n');

/** A bare origin whose HEAD is `trunk` (so nothing passes by assuming `main`), holding feat/demo-b with its artefact; a clone of it. */
function buildRepos(root) {
  const origin = path.join(root, 'origin.git');
  const clone = path.join(root, 'clone');
  gitAt(root, 'init', '-q', '--bare', '-b', 'trunk', origin);
  gitAt(root, 'clone', '-q', origin, clone);
  gitAt(clone, 'checkout', '-q', '-b', `feat/${SLUG}`);
  const dir = path.join(clone, 'docs', 'design', SLUG);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'architecture.md'), ['# B', '', SPEC, '## 3. Findings', ''].join('\n'));
  gitAt(clone, 'add', '.');
  gitAt(clone, 'commit', '-q', '-m', 'artefact');
  gitAt(clone, 'push', '-q', 'origin', `feat/${SLUG}`, `feat/${SLUG}:trunk`);
  return clone;
}

const repo = (t) => gitFixture(t, 'stack-base', buildRepos);
const gitIn = (cwd) => (args) => gitAt(cwd, ...args);

/** A host whose `reviews` filters `prs` by the query's head and state; every write is kept. */
function stubHost(prs) {
  const writes = [];
  const host = {
    cli: 'gh',
    reviews: ({ head, state }) => prs.filter((pr) => (head === undefined || pr.head === head) && (state === 'all' || pr.state === state)),
    open: (args) => (writes.push(['open', args]), { number: 42 }),
    edit: (number, change) => writes.push(['edit', number, change]),
    upsertComment: () => 'none',
  };
  return { host, writes };
}

const pr = (over) => ({ number: 1, state: 'open', base: 'trunk', head: 'feat/a', headSha: 'a'.repeat(40), body: '', crossRepo: false, ...over });

/** A git runner that records every call and answers none, so a default-branch read shows as a call. */
function silentGit() {
  const calls = [];
  const run = (args) => {
    calls.push(args);
    throw new Error(`git ${args.join(' ')}: not answered`);
  };
  return { run, calls };
}

test('a main-cut record\'s PR goes to the pilot branch', () => {
  const { host } = stubHost([]);
  const git = silentGit();
  assert.equal(prBase({ git: git.run, host, base: 'main', name: 'hazzardrust-pilot' }), 'hazzardrust-pilot');
  assert.deepEqual(git.calls, [], 'prBase asks the remote for no default branch');
  // The legacy base is unchanged (user-pilot-branch L8).
  assert.equal(prBase({ git: git.run, host, base: 'pilot', name: 'pilot' }), 'pilot');
  // Any other plain branch name is no run base.
  assert.throws(() => prBase({ git: git.run, host, base: 'trunk', name: 'hazzardrust-pilot' }), /record base "trunk" is not hazzardrust-pilot or feat\/<slug>/);
});

test('a merged lower run\'s chain goes to the pilot branch', () => {
  const merged = stubHost([pr({ number: 5, head: 'feat/a', state: 'merged' })]);
  const git = silentGit();
  assert.equal(prBase({ git: git.run, host: merged.host, base: 'feat/a', name: 'hazzardrust-pilot' }), 'hazzardrust-pilot');
  assert.deepEqual(git.calls, []);
});

test('a live chain stays put', () => {
  const git = silentGit();
  const open = stubHost([pr({ number: 5, head: 'feat/a', state: 'open' })]);
  assert.equal(prBase({ git: git.run, host: open.host, base: 'feat/a', name: 'hazzardrust-pilot' }), 'feat/a');
  // A fork's merged PR from a branch of the same name is not a's.
  const fork = stubHost([pr({ number: 6, head: 'feat/a', state: 'merged', crossRepo: true })]);
  assert.equal(prBase({ git: git.run, host: fork.host, base: 'feat/a', name: 'hazzardrust-pilot' }), 'feat/a');
});

test('a status write does not undo a retarget', (t) => {
  const cwd = repo(t);
  const record = { slug: SLUG, feature: 'b does a thing', base: 'feat/a', slices: [] };
  const body = featureBody(SPEC, record, '');
  // a's PR has merged and b's PR was retargeted to the pilot branch: the record still says feat/a (L6).
  const { host, writes } = stubHost([
    pr({ number: 5, head: 'feat/a', state: 'merged' }),
    pr({ number: 7, head: `feat/${SLUG}`, state: 'open', base: 'pilot', body }),
  ]);
  assert.equal(prBase({ git: gitIn(cwd), host, base: 'feat/a', name: 'pilot' }), 'pilot');

  const out = syncFeaturePr({ host, git: gitIn(cwd), record });

  assert.deepEqual(writes, []);
  assert.deepEqual(out, { line: 'feature PR #7 unchanged', number: 7, wrote: 'unchanged' });
});
