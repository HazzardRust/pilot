/**
 * The feature PR with the pictures an agent chose (pr-screenshots spec 1-3, 5, 7, 8): `syncFeaturePr` over the real host
 * adapter and a fake `gh` that keeps the pull request's state between updates, as GitHub does. Nothing reaches GitHub.
 */

import { gitFixture } from './lib/git-fixture.mjs';
import { seed } from './lib/seed.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { hostFor } from '../../deck/host.mjs';
import { syncFeaturePr } from '../feature-pr.mjs';
import { git as gitAt } from '../pilot-branch.mjs';
import { planHome, savePlan } from '../plan-home.mjs';

const ARTEFACT = 'plans/demo/architecture.md';
const OVERVIEW = '- **What changes**: The clock shows seconds.';
const PNG = fs.readFileSync(new URL('../../deck/test/fixtures/png/drawn.png', import.meta.url));
const bodyAt = (built) => `## Overview\n\n${OVERVIEW}\n\nBuilt so far: ${built} of 2 parts.\n\nThe footer\n`;

/** A clone whose `feat/demo` has a commit of its own, and a run store holding the signed plan; `choose` writes the picture list. */
function scratch(t) {
  const before = process.env.PILOT_DECK_DIR;
  t.after(() => (before === undefined ? delete process.env.PILOT_DECK_DIR : (process.env.PILOT_DECK_DIR = before)));
  const made = gitFixture(t, 'feature-pr-pictures', (root) => {
    const { origin } = seed(root, [
      { branch: 'pilot', files: { 'clock.txt': 'one\n' }, message: 'base' },
      { branch: 'feat/demo', files: { 'clock.txt': 'two\n' }, message: 'seconds' },
    ]);
    const work = path.join(root, 'work');
    execFileSync('git', ['clone', '-q', '-b', 'pilot', origin, work], { cwd: root, stdio: 'pipe' });
    gitAt(work, 'config', 'pilot.branch', 'pilot');
    const store = path.join(root, 'store');
    process.env.PILOT_DECK_DIR = store;
    const home = planHome({ repo: work, slug: 'demo', artefact: ARTEFACT });
    fs.mkdirSync(home.dir, { recursive: true });
    fs.writeFileSync(home.file('architecture.md'), `# Demo\n\n## Overview\n\n${OVERVIEW}\n\n## 2. Spec\n`);
    fs.writeFileSync(home.file('brief.md'), '## PR footer\n\n```\nThe footer\n```\n');
    return { work, store, folder: home.file('pr-pictures'), planVersion: savePlan({ repo: work, slug: 'demo', artefact: ARTEFACT }).version };
  });
  process.env.PILOT_DECK_DIR = made.store;
  const choose = (list) => {
    fs.mkdirSync(made.folder, { recursive: true });
    fs.writeFileSync(path.join(made.folder, 'shot.png'), PNG);
    fs.writeFileSync(path.join(made.folder, 'list.md'), list);
  };
  return { ...made, choose };
}

/** A `gh` holding one pull request; `state.attach` is how `--attach` goes: `ok`, `old` (no such flag), `partial` (the first file only; its error names the file by the path it was given) or `late` (all of them, then an error). */
function ghWithState() {
  const state = { body: null, attach: 'ok', uploads: 0, bodies: [] };
  const answer = () => ({ number: 7, state: 'OPEN', baseRefName: 'pilot', headRefName: 'feat/demo', headRefOid: 'a'.repeat(40), body: state.body.replaceAll('\n', '\r\n'), isCrossRepository: false });
  const run = (args) => {
    const [, verb] = args;
    if (verb === 'list') return JSON.stringify(state.body === null ? [] : [answer()]);
    if (verb === 'view') return JSON.stringify(answer());
    const files = args.filter((arg, at) => args[at - 1] === '--attach');
    if (files.length > 0 && state.attach === 'old') throw Object.assign(new Error('Command failed: gh'), { status: 1, stderr: 'unknown flag: --attach\n\nUsage:  gh pr edit\n' });
    let body = fs.readFileSync(args[args.indexOf('--body-file') + 1], 'utf8');
    for (const file of state.attach === 'partial' ? files.slice(0, 1) : files) {
      state.uploads += 1;
      body = body.replace(`(./${path.basename(file)})`, `(https://github.com/user-attachments/assets/${state.uploads})`);
    }
    state.body = body;
    state.bodies.push(body);
    if (files.length > 0 && state.attach === 'partial') throw Object.assign(new Error('Command failed: gh'), { status: 1, stderr: `failed to upload ${files[1]}: HTTP 502\n` });
    if (files.length > 0 && state.attach === 'late') throw new Error('spawnSync gh ETIMEDOUT');
    return 'https://github.com/o/r/pull/7\n';
  };
  return { state, run };
}

/** One update of the feature PR with `built` of its 2 parts built; answers its line. */
function update({ work, planVersion }, run, built = 0) {
  const git = (args) => gitAt(work, ...args);
  const slices = [1, 2].map((n) => ({ slice: `S${n} a part`, state: n <= built ? 'integrated' : 'planned' }));
  const record = { slug: 'demo', feature: 'a clock', base: 'pilot', artefact: ARTEFACT, plan: { artefact: ARTEFACT, planVersion }, slices };
  return syncFeaturePr({ host: hostFor(work, { git, run }), git, record }).line;
}

const block = (body) => /<!-- pilot:pictures [0-9a-f]{16} -->[^]*<!-- \/pilot:pictures -->\n\n/.exec(body)?.[0];

test('no pictures changes nothing', (t) => {
  const made = scratch(t);
  const { state, run } = ghWithState();
  assert.equal(update(made, run), 'feature PR #7 opened');
  assert.equal(state.body, bodyAt(0), 'with no folder');
  made.choose('\n');
  assert.equal(update(made, run, 1), 'feature PR #7 updated');
  assert.equal(state.body, bodyAt(1), 'with an empty list');
  assert.equal(state.uploads, 0);
});

test('a chosen set is uploaded once, and a changed or emptied list changes it', (t) => {
  const made = scratch(t);
  const { state, run } = ghWithState();
  made.choose('![The clock, stopped](shot.png)\n![The clock, running](shot.png)\n');
  assert.equal(update(made, run), 'feature PR #7 opened', 'the text first, then its pictures');
  assert.equal(state.bodies[0], bodyAt(0));
  for (const built of [1, 2]) assert.equal(update(made, run, built), 'feature PR #7 updated');
  assert.equal(update(made, run, 2), 'feature PR #7 unchanged');
  assert.equal(state.uploads, 2, 'each picture once');
  const at = (n) => `https://github.com/user-attachments/assets/${n}`;
  const shown = block(state.body);
  assert.equal(state.body, bodyAt(2).replace('The footer', `${shown}The footer`), 'under the built count');
  assert.deepEqual(shown.split('\n\n').slice(1, 5), [`![The clock, stopped](${at(1)})`, 'The clock, stopped', `![The clock, running](${at(2)})`, 'The clock, running']);

  made.choose('![The clock, wound up](shot.png)\n');
  assert.equal(update(made, run, 2), 'feature PR #7 updated');
  assert.equal(state.uploads, 3);
  assert.deepEqual(block(state.body).split('\n\n').slice(1, 3), [`![The clock, wound up](${at(3)})`, 'The clock, wound up']);
  made.choose('');
  update(made, run, 2);
  assert.equal(state.body, bodyAt(2));
});

test('a failed upload leaves the text right, and is tried again', (t) => {
  const made = scratch(t);
  const { state, run } = ghWithState();
  update(made, run);
  made.choose('![One](shot.png)\n![Two](shot.png)\n');
  for (const [attach, why] of [['old', 'this gh cannot upload pictures; update gh'], ['partial', 'failed to upload picture-2.png: HTTP 502']]) {
    state.attach = attach;
    for (const [built, did] of [[1, 'updated'], [2, 'updated'], [2, 'unchanged']]) {
      const line = update(made, run, built);
      assert.ok(line.endsWith(`; pictures not added: ${why}`), line);
      // A partial upload did write, so putting the text right is an update each time.
      assert.ok(line.startsWith(`feature PR #7 ${attach === 'partial' ? 'updated' : did}`), line);
      assert.equal(state.body, bodyAt(built));
    }
  }
  state.attach = 'ok';
  assert.equal(update(made, run, 2), 'feature PR #7 updated');
  assert.ok(block(state.body));
  const uploads = state.uploads;

  // The host's own check for personal text refuses the edit that carries the pictures, not the text's.
  made.choose('![Sent by jane.doe@acme.io](shot.png)\n');
  assert.match(update(made, run, 1), /^feature PR #7 updated; pictures not added: .*email address/);
  assert.equal(state.body, bodyAt(1));
  assert.equal(state.uploads, uploads);
});

test('pictures that did arrive are kept, whatever gh said', (t) => {
  const made = scratch(t);
  const { state, run } = ghWithState();
  update(made, run);
  made.choose('![One](shot.png)\n');
  state.attach = 'late';
  assert.equal(update(made, run, 1), 'feature PR #7 updated');
  assert.ok(block(state.body));
  assert.equal(update(made, run, 2), 'feature PR #7 updated');
  assert.equal(state.uploads, 1);
});

test('a refused set leaves the text right and uploads nothing', (t) => {
  const made = scratch(t);
  const { state, run } = ghWithState();
  made.choose('![One](shot.png)\n![Two](../shot.png)\n');
  assert.equal(update(made, run), 'feature PR #7 opened; pictures not added: ../shot.png is not a file in the pr-pictures folder');
  assert.equal(state.body, bodyAt(0));
  assert.equal(state.uploads, 0);
});

test('a run whose plan is in the repository takes no pictures', (t) => {
  const made = scratch(t);
  const { state, run } = ghWithState();
  const artefact = 'docs/design/demo/architecture.md';
  const folder = path.join(made.work, 'docs', 'design', 'demo', 'pr-pictures');
  gitAt(made.work, 'checkout', '-q', 'feat/demo');
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(made.work, artefact), `# Demo\n\n## Overview\n\n${OVERVIEW}\n\n## 2. Spec\n\n1. Seconds.\n`);
  fs.writeFileSync(path.join(folder, 'shot.png'), PNG);
  fs.writeFileSync(path.join(folder, 'list.md'), '![One](shot.png)\n');
  gitAt(made.work, 'add', 'docs');
  gitAt(made.work, '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'the plan');
  gitAt(made.work, 'push', '-q', 'origin', 'feat/demo');
  const git = (args) => gitAt(made.work, ...args);
  const record = { slug: 'demo', feature: 'a clock', base: 'pilot', artefact, plan: { artefact }, slices: [{ slice: 'S1 a part', state: 'planned' }] };
  for (const state of ['planned', 'integrated']) {
    record.slices[0].state = state;
    assert.doesNotMatch(syncFeaturePr({ host: hostFor(made.work, { git, run }), git, record }).line, /pictures/);
  }
  assert.equal(state.uploads, 0);
  assert.equal(block(state.body), undefined);
});
