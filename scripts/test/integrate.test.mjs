/**
 * `pilot integrate [<slice-branch>]` (independence spec 22.1): one call merges a slice
 * into the feature branch, installs when the lockfile moved, runs the tests, and on
 * green pushes and commits the run record the deck wrote. On red it pushes nothing,
 * commits nothing, and names the failing tests.
 *
 * Every case runs against a scratch bare "origin" and a clone of it; nothing here
 * reaches a real remote. The test command is a one-line node script that prints the
 * summary lines `node --test` prints.
 */

// A red run's log goes under a home of this process's own, never the real one; the
// fixture seam imports fake-home.mjs first.
import { gitFixture } from './lib/git-fixture.mjs';
import { seed } from './lib/seed.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const { integrate, main } = await import('../integrate.mjs');
const { signedGaps } = await import('../signed-parts.mjs');
const { githubHost } = await import('../../deck/host-github.mjs');
const { KIND_QUESTION, KIND_TICKET } = await import('../../deck/items.mjs');
const { addReply, closeItem, reopenItem, resolveItem } = await import('../../deck/store.mjs');
const { archiveOld } = await import('../../deck/store-archive.mjs');
const { readDeck, writeDeck } = await import('../../deck/store-core.mjs');
const { takeDefault } = await import('../../deck/store-defaults.mjs');
const { postStored, tempDeck } = await import('../../deck/testUtils.mjs');
const { savePlan } = await import('../plan-home.mjs');

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

/** A bare origin, a clone on `feat/x`, and a pushed `slice/a` that adds one file. */
function scratchRepos(t, sliceFiles = { 'a.txt': 'a\n' }) {
  return gitFixture(t, `integrate:scratchRepos:${JSON.stringify(sliceFiles)}`, (root) => buildScratchRepos(root, sliceFiles));
}

/** origin seeded in two git (test-body-git S1), then `work` cloned on `feat/x`, origin/HEAD at main; `before` is the tip feat/x, main and pilot share. */
function buildScratchRepos(root, sliceFiles) {
  const { origin, sha } = seed(root, [
    { branch: 'feat/x', files: { 'base.txt': 'base\n' }, message: 'base' },
    { branch: 'slice/a', files: sliceFiles, message: 'the slice' },
  ], { main: 'feat/x', pilot: 'feat/x' });
  const work = path.join(root, 'work');
  git(root, 'clone', '-q', '-b', 'feat/x', origin, work);
  return { origin, work, before: sha['feat/x'] };
}

const passing = `node -e "console.log('ℹ pass 3'); console.log('ℹ fail 0')"`;
const failing = `node -e "console.log('✖ broken thing (1.2ms)'); console.log('ℹ pass 2'); console.log('ℹ fail 1'); process.exit(1)"`;
// The base is pilot, which feat/x already holds; gh knows no PR.
const host = githubHost((args) => (args[0] === 'pr' ? '[]' : 'me\n'));
const quiet = { install: () => {}, host };

test('green: a no-ff merge naming the slice, pushed, reported in one line', (t) => {
  const { origin, work } = scratchRepos(t);

  const result = integrate('slice/a', { cwd: work, test: passing, ...quiet });

  assert.equal(result.ok, true);
  // One read per repository state where the asserts below each keep their own expected value (L5).
  const [head, subject, parents] = git(work, 'log', '-1', '--format=%h%n%s%n%P').split('\n');
  assert.equal(result.line, `integrated slice/a at ${head} (base pilot@${git(work, 'rev-parse', '--short', 'origin/pilot')}): 3 pass, 0 fail; pushed; deleted slice/a`);
  assert.doesNotMatch(result.line, /\n/);
  assert.equal(subject, 'Merge slice/a');
  assert.equal(parents.split(' ').length, 2, 'a merge commit, not a fast-forward');
  assert.equal(git(origin, 'rev-parse', 'feat/x'), git(work, 'rev-parse', 'HEAD'), 'pushed');
});

test('green: the run record the deck wrote is committed after the merge and pushed again', (t) => {
  const { origin, work } = scratchRepos(t);
  const record = path.join(work, 'docs', 'design', 'x', 'run.json');
  fs.mkdirSync(path.dirname(record), { recursive: true });
  fs.writeFileSync(record, '{"slug": "x", "slices": [{"slice": "S1 The first slice", "branch": "slice/a"}]}\n');

  const result = integrate('slice/a', { cwd: work, test: passing, trailers: ['Claude-Session: s'], ...quiet });

  assert.equal(result.ok, true);
  assert.equal(git(work, 'status', '--porcelain'), '', 'nothing left uncommitted');
  const [subject, body] = git(work, 'log', '-1', '--format=%s%x00%B').split('\0');
  assert.equal(subject, 'chore(x): run record');
  assert.match(body, /Claude-Session: s/, 'the trailer rides on it');
  assert.match(git(work, 'log', '-2', '--format=%B'), /feat\(x\): S1 the first slice[\s\S]*Claude-Session: s/, 'and on the merge, subjected from the record');
  assert.equal(git(origin, 'rev-parse', 'feat/x'), git(work, 'rev-parse', 'HEAD'), 'both pushed');
});

test('red: nothing merged, committed or pushed, and the failing tests are named', (t) => {
  const { before, origin, work } = scratchRepos(t);

  const result = integrate('slice/a', { cwd: work, test: failing, ...quiet });

  assert.equal(result.ok, false);
  assert.match(result.line, /^NOT integrated slice\/a: slice\/a merged red: 2 pass, 1 fail; failing: broken thing \(unexplained\); log .+\.log; not pushed$/);
  assert.deepEqual(result.failing, ['broken thing']);
  assert.equal(git(work, 'rev-parse', 'HEAD'), before, 'no commit');
  assert.equal(git(work, 'status', '--porcelain'), '', 'the merge was undone');
  assert.equal(git(origin, 'rev-parse', 'feat/x'), before, 'nothing pushed');
});

test('a red gate that rewrote a merged file still resets', (t) => {
  const { before, work } = scratchRepos(t, { 'a.txt': 'a\n' });
  const rewriting = `node -e "require('fs').writeFileSync('a.txt','rebuilt\\n'); console.log('ℹ pass 0'); console.log('ℹ fail 1'); process.exit(1)"`;

  const result = integrate('slice/a', { cwd: work, test: rewriting, ...quiet });

  assert.equal(result.ok, false);
  assert.match(result.line, /merged red/);
  assert.doesNotMatch(result.line, /mid-merge/);
  assert.equal(git(work, 'rev-parse', 'HEAD'), before, 'HEAD is at start');
  assert.equal(fs.existsSync(path.join(work, '.git', 'MERGE_HEAD')), false, 'no merge in progress');
  assert.equal(git(work, 'status', '--porcelain'), '', 'the merge was undone');
});

test('a red gate keeps a run.json the slice staged and the deck rewrote, and names the stuck reset', (t) => {
  const record = 'docs/design/x/run.json';
  const { work } = scratchRepos(t, { [record]: '{"slug":"x"}\n' });
  const rewriting = `node -e "require('fs').writeFileSync('${record}','{\\"deck\\":1}\\n'); console.log('ℹ pass 0'); console.log('ℹ fail 1'); process.exit(1)"`;

  const result = integrate('slice/a', { cwd: work, test: rewriting, ...quiet });

  assert.equal(fs.readFileSync(path.join(work, record), 'utf8'), '{"deck":1}\n', 'the deck write survives');
  assert.match(result.line, /reset failed/);
});

test('a reset that cannot run is named', (t) => {
  const { work } = scratchRepos(t);
  const locking = `node -e "require('fs').writeFileSync('.git/index.lock',''); console.log('ℹ pass 0'); console.log('ℹ fail 1'); process.exit(1)"`;

  const result = integrate('slice/a', { cwd: work, test: locking, ...quiet });

  assert.equal(result.ok, false);
  assert.match(result.line, /; reset failed \(.+\): .+ is left mid-merge$/);
});

test('a failed install aborts the merge and answers in one line, rather than throwing mid-merge', (t) => {
  const { before, work } = scratchRepos(t, { 'package-lock.json': '{}\n', 'package.json': '{}\n' });
  const install = () => {
    throw new Error('npm ci exited 1');
  };

  const result = integrate('slice/a', { cwd: work, test: passing, install, host });

  assert.equal(result.ok, false);
  assert.equal(result.line, 'NOT integrated slice/a: the install failed (npm ci exited 1); not pushed');
  assert.equal(git(work, 'rev-parse', 'HEAD'), before);
  assert.equal(git(work, 'status', '--porcelain'), '', 'the merge was undone');
});

test('a slice that moves pnpm-lock.yaml installs again, though node_modules is there', (t) => {
  const { work } = scratchRepos(t, { 'pnpm-lock.yaml': 'a\n', 'package.json': '{}\n' });
  fs.mkdirSync(path.join(work, 'node_modules'));
  fs.appendFileSync(path.join(work, '.git', 'info', 'exclude'), 'node_modules\n');
  let installs = 0;

  integrate('slice/a', { cwd: work, test: passing, install: () => { installs += 1; }, host });

  assert.equal(installs, 1);
});

test('a push that fails after a green run says the merge is local, in one line', (t) => {
  const { origin, work } = scratchRepos(t);
  fs.writeFileSync(path.join(origin, 'hooks', 'pre-receive'), '#!/bin/sh\necho refused >&2\nexit 1\n', { mode: 0o755 });

  const result = integrate('slice/a', { cwd: work, test: passing, ...quiet });

  assert.equal(result.ok, false);
  assert.match(result.line, /^integrated slice\/a locally at [0-9a-f]+ \(base pilot@[0-9a-f]+\): 3 pass, 0 fail; push or record failed \(/);
  assert.doesNotMatch(result.line, /\n/);
});

test('integrate on a default-branch HEAD refuses and pushes nothing', (t) => {
  const { before, origin, work } = scratchRepos(t);
  git(work, 'checkout', '-q', '-b', 'main', 'origin/main');

  const result = integrate('slice/a', { cwd: work, test: passing, ...quiet });

  assert.equal(result.ok, false);
  assert.match(result.line, /^NOT integrated slice\/a: refusing to push main: it is the default branch \(main\); nothing merged or pushed$/);
  assert.equal(git(work, 'rev-parse', 'HEAD'), before, 'nothing merged');
  assert.equal(git(work, 'status', '--porcelain'), '');
  assert.equal(git(origin, 'rev-parse', 'main'), before, 'nothing pushed');
});

test('integrate on the pilot branch refuses by name: land is the only way onto pilot', (t) => {
  const { before, origin, work } = scratchRepos(t);
  git(work, 'checkout', '-q', '-b', 'pilot', 'origin/pilot');

  const result = integrate('slice/a', { cwd: work, test: passing, ...quiet });

  assert.equal(result.ok, false);
  assert.match(result.line, /^NOT integrated slice\/a: refusing to integrate onto pilot: pilot land is the only way onto it; nothing merged or pushed$/);
  assert.equal(git(work, 'rev-parse', 'HEAD'), before, 'nothing merged');
  assert.equal(git(origin, 'rev-parse', 'pilot'), before, 'nothing pushed');
});

test('a red run with no count line says the tests were red', (t) => {
  const { work } = scratchRepos(t);

  const result = integrate(undefined, { cwd: work, test: 'node -e "process.exit(1)"', ...quiet });

  assert.match(result.line, /^base NOT taken: pilot@[0-9a-f]{7} merged red: exit 1; log .+\.log; not pushed$/);
});

test('--no-push merges and tests but leaves origin alone', (t) => {
  const { before, origin, work } = scratchRepos(t);

  const result = integrate('slice/a', { cwd: work, test: passing, push: false, ...quiet });

  assert.equal(result.ok, true);
  assert.match(result.line, /; not pushed \(--no-push\)$/);
  assert.equal(git(origin, 'rev-parse', 'feat/x'), before);
});

test('the install runs when the lockfile changed or node_modules is missing, and not otherwise', (t) => {
  const installs = [];
  const install = (cwd) => installs.push(cwd);

  const locked = scratchRepos(t, { 'package-lock.json': '{}\n' });
  fs.writeFileSync(path.join(locked.work, 'package.json'), '{}\n');
  fs.mkdirSync(path.join(locked.work, 'node_modules'));
  integrate('slice/a', { cwd: locked.work, test: passing, install, host, push: false });
  assert.equal(installs.length, 1, 'the slice changed the lockfile');

  const plain = scratchRepos(t);
  fs.writeFileSync(path.join(plain.work, 'package.json'), '{"dependencies":{"a":"1"}}\n');
  integrate('slice/a', { cwd: plain.work, test: passing, install, host, push: false });
  assert.equal(installs.length, 2, 'a dependency and no node_modules');

  const none = scratchRepos(t);
  integrate('slice/a', { cwd: none.work, test: passing, install, host, push: false });
  assert.equal(installs.length, 2, 'no package.json, nothing to install');
});

test('with no run record the merge names the branch alone', (t) => {
  const { work } = scratchRepos(t);

  integrate('slice/a', { cwd: work, test: passing, install: () => {}, host, push: false });

  assert.equal(git(work, 'log', '-1', '--format=%s'), 'Merge slice/a');
});

test('a red pilot integrate names each failing test once', (t) => {
  const { work } = scratchRepos(t);
  const four = `node -e "for (const n of ['one', 'two', 'three', 'four']) console.log('✖ broken ' + n); console.log('ℹ pass 0'); console.log('ℹ fail 4'); process.exit(1)"`;
  const out = [];
  const write = process.stdout.write;
  process.stdout.write = (text) => out.push(String(text));
  let code;
  try {
    code = main(['slice/a', '--no-push'], { cwd: work, test: four, ...quiet });
  } finally {
    process.stdout.write = write;
  }

  assert.equal(code, 1);
  for (const n of ['one', 'two', 'three', 'four']) assert.equal(out.join('').split(`broken ${n}`).length, 2, `broken ${n} once:\n${out.join('')}`);
});

test('main exits 2 when it refuses for a missing test command outside npm', (t) => {
  const { work } = scratchRepos(t);
  const here = process.cwd();
  const write = process.stdout.write;
  process.stdout.write = () => true;
  try {
    process.chdir(work);
    assert.equal(main(['slice/a', '--no-push']), 2);
  } finally {
    process.chdir(here);
    process.stdout.write = write;
  }
});

test('a repository without package.json and without git config pilot.test is refused before any merge', (t) => {
  const { before, origin, work } = scratchRepos(t);

  const result = integrate('slice/a', { cwd: work, push: false, ...quiet });

  assert.equal(result.ok, false);
  assert.equal(result.code, 2);
  assert.equal(result.line, 'NOT integrated slice/a: pilot does not know how to test here; set git config pilot.test "<command>"');
  assert.equal(git(work, 'rev-parse', 'HEAD'), before, 'nothing merged');
  assert.equal(git(work, 'status', '--porcelain'), '');
  assert.equal(fs.existsSync(path.join(work, 'a.txt')), false, 'the slice is not in the tree');
  assert.equal(git(origin, 'rev-parse', 'feat/x'), before, 'nothing pushed');
});

test('the same repository with git config pilot.test integrates', (t) => {
  const { work } = scratchRepos(t);
  git(work, 'config', 'pilot.test', `node -e "console.log('ℹ pass 4'); console.log('ℹ fail 0')"`);

  const result = integrate('slice/a', { cwd: work, push: false, ...quiet });

  assert.equal(result.ok, true);
  assert.match(result.line, /: 4 pass, 0 fail; not pushed/);
});

test('an npm repository runs npm test', (t) => {
  const { work } = scratchRepos(t);
  fs.writeFileSync(path.join(work, 'package.json'), JSON.stringify({ scripts: { test: "node -e \"console.log('ℹ pass 7'); console.log('ℹ fail 0')\"" } }));
  git(work, 'add', 'package.json');
  git(work, 'commit', '-q', '-m', 'npm');
  git(work, 'push', '-q', 'origin', 'feat/x');
  fs.mkdirSync(path.join(work, 'node_modules'));

  const result = integrate('slice/a', { cwd: work, push: false, ...quiet });

  assert.equal(result.ok, true);
  assert.match(result.line, /: 7 pass, 0 fail; not pushed/);
});

test('no manager installs without package.json, even when the slice moves a lockfile', (t) => {
  const installs = [];
  const { work } = scratchRepos(t, { 'package-lock.json': '{}\n' });

  const result = integrate('slice/a', { cwd: work, test: passing, install: (cwd) => installs.push(cwd), host, push: false });

  assert.equal(result.ok, true);
  assert.deepEqual(installs, []);
});

test('a base-only call reads no run record', (t) => {
  const { work } = scratchRepos(t);
  const record = path.join(work, 'docs', 'design', 'x', 'run.json');
  fs.mkdirSync(path.dirname(record), { recursive: true });
  fs.writeFileSync(record, '{"slug": "x", "slices": []}\n');

  const result = integrate(undefined, { cwd: work, test: passing, ...quiet, push: false });

  assert.equal(result.ok, true, result.line);
});

const ARCHITECTURE = '## 2. Spec\n\n## 8. Slices\n\n| Slice | Title |\n|---|---|\n| S1 | The first slice |\n';
const signedSlice = '# S1 The first slice\n\n## Interface\n\n```\nthreadView(id): { title, detail?: object, body }\n```\n';
const cutSlice = signedSlice.replace(' detail?: object,', '');
const HOUR = 3_600_000;

/** Run `x` on a deck of the test's own, its plan written to `dir`: `write` puts files there, `ticket` posts the ticket with `plan`. */
function pictureRun(t) {
  const deck = tempDeck(t);
  const { work, before } = scratchRepos(t);
  const at = (dir) => ({
    write(files) {
      for (const [name, text] of Object.entries({ 'architecture.md': ARCHITECTURE, ...files })) {
        fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
        fs.writeFileSync(path.join(dir, name), text);
      }
    },
    ticket(plan) {
      const { id } = postStored({ kind: KIND_TICKET, title: 'x', body: 'x', repo: work, state: 'yellow', plan });
      fs.writeFileSync(path.join(dir, 'run.json'), JSON.stringify({ slug: 'x', ticket: id, slices: [{ slice: 'S1 The first slice', branch: 'slice/a' }] }));
      return id;
    },
  });
  const slice = () => integrate('slice/a', { cwd: work, test: passing, ...quiet, push: false });
  const refused = (why) => {
    const result = slice();
    assert.equal(result.ok, false, result.line);
    assert.match(result.line, why);
    assert.equal(git(work, 'rev-parse', 'HEAD'), before, 'HEAD is where it was');
    assert.equal(fs.existsSync(path.join(work, '.git', 'MERGE_HEAD')), false, 'no merge in progress');
  };
  return { deck, work, at, slice, refused };
}

test("a dropped part stops the slice until the user's own answer, read at the version a private plan was signed at", (t) => {
  const { deck, work, at, slice, refused } = pictureRun(t);
  git(work, 'config', 'pilot.plans', 'x-0123456789ab');
  const run = at(path.join(deck, 'plans', 'x-0123456789ab', 'x'));
  run.write({ 'slices/S1.md': signedSlice });
  const signed = savePlan({ repo: work, slug: 'x' }).version;
  run.write({ 'slices/S1.md': cutSlice });
  const replanned = savePlan({ repo: work, slug: 'x' }).version;
  const sha = git(work, 'rev-parse', 'HEAD');
  const ticket = run.ticket({ artefact: 'plans/x/architecture.md', sha, planVersion: replanned, signed: { sha, planVersion: signed } });
  refused(/^NOT integrated slice\/a: S1 dropped the interface name `detail`: build it as signed; .*not pushed$/);

  const asked = (more) => postStored({ kind: KIND_QUESTION, title: 'Drop detail?', body: 'x', repo: work, ticket, options: ['Build it as signed', 'Drop it'], recommended: 'Build it as signed', postedAt: new Date(Date.now() - HOUR).toISOString(), ...more }).id;
  const naming = (id) => run.write({ 'slices/S1.md': cutSlice.replace('## Interface', `Cut: detail, ${id}\n\n## Interface`) });
  const timed = asked();
  naming(timed);
  refused(/not a question on this ticket where the user picked "Drop it" over the recommended option/);
  takeDefault(timed);
  refused(/not a question on this ticket where the user picked "Drop it" over the recommended option/);
  const elsewhere = asked({ ticket: 'itm_ffffffffffff' });
  addReply(elsewhere, 'Drop it');
  naming(elsewhere);
  refused(/not a question on this ticket/);

  const answered = asked();
  naming(answered);
  for (const press of [() => addReply(answered, 'Teach me'), () => closeItem(answered), () => reopenItem(answered), () => addReply(answered, 'Build it as signed\n\nI use it.')]) {
    press();
    refused(/not a question on this ticket/);
  }
  addReply(answered, 'Drop it');
  // Closed long ago with its ticket, both are in the archive alone.
  const store = readDeck();
  for (const item of store.items) Object.assign(item, { resolvedAt: '2026-01-01T00:00:00.000Z', resolution: 'Done.', notice: false });
  writeDeck(store);
  assert.ok(archiveOld().moved.includes(answered));
  const done = slice();
  assert.equal(done.ok, true, done.line);
});

test('a file with no row does not count', (t) => {
  const { work, at } = pictureRun(t);
  const dir = path.join(work, 'docs', 'design', 'x');
  const run = at(dir);
  const S2 = '# S2 The list\n\n## Behaviours\n\n1. `the list opens a draft` (run): seen.\n';
  const left = S2.replace('the list opens a draft', 'cut before signing');
  run.write({ 'architecture.md': `${ARCHITECTURE}| S2 | The list |\n`, 'slices/S1.md': signedSlice, 'slices/S2.md': S2, 'slices/S3.md': left });
  git(work, 'add', 'docs');
  git(work, 'commit', '-qm', 'plan');
  const sha = git(work, 'rev-parse', 'HEAD');
  const ticket = run.ticket({ artefact: 'docs/design/x/architecture.md', sha, signed: { sha } });
  const gaps = (slices) => signedGaps({ cwd: work, found: { record: { ticket, slices }, dir }, built: false });
  assert.deepEqual(gaps([{ slice: 'S1 The first slice' }]), ['S2 dropped the behaviour `the list opens a draft`: build it as signed']);
  assert.deepEqual(gaps([{ slice: 'S1 The first slice' }, { slice: 'S2 The list' }]), []);
  assert.deepEqual(gaps(undefined), [], 'a record with no rows counts every file');
});

/** `allowed(presses, more)`: whether a new question, after `presses` on it, lets run `x` cut `detail`; `more` changes the question. */
function cutQuestion(t) {
  const { work, at } = pictureRun(t);
  const dir = path.join(work, 'docs', 'design', 'x');
  const run = at(dir);
  run.write({ 'slices/S1.md': signedSlice });
  git(work, 'add', 'docs');
  git(work, 'commit', '-qm', 'plan');
  const sha = git(work, 'rev-parse', 'HEAD');
  const ticket = run.ticket({ artefact: 'docs/design/x/architecture.md', sha, signed: { sha } });
  return (presses, more) => {
    const { id } = postStored({ kind: KIND_QUESTION, title: 'Drop detail?', body: 'x', repo: work, ticket, options: ['Build it as signed', 'Drop it'], recommended: 'Build it as signed', ...more });
    for (const press of presses) press(id);
    run.write({ 'slices/S1.md': cutSlice.replace('## Interface', `Cut: detail, ${id}\n\n## Interface`) });
    return signedGaps({ cwd: work, found: { record: { ticket }, dir }, built: false }).length === 0;
  };
}
const say = (text) => (id) => addReply(id, text);
const resolve = (id) => resolveItem(id, 'Dropping it.');

test('only "Drop it", picked over the recommended option, allows a cut', (t) => {
  const allowed = cutQuestion(t);
  const image = { path: 'shot.png', name: 'shot.png' };
  const refused = ['no', 'No, keep it', 'what does detail do?', 'build it as signed', 'Build it as signed', 'Teach me', 'Assume the default', 'Drop it?'];
  assert.deepEqual(refused.filter((text) => allowed([say(text)])), []);
  assert.equal(allowed([(id) => addReply(id, '', [image])]), false, 'a file with no words');
  assert.equal(allowed([closeItem]), false, 'a Close');
  assert.equal(allowed([say('Assume the default')], { blocking: true }), false, 'the default of a blocking question');
  assert.equal(allowed([say('Build it as signed')], { recommended: undefined }), false, 'no recommended option');
  assert.equal(allowed([say('Drop it')], { recommended: undefined }), false, 'no recommended option to turn down');
  assert.equal(allowed([say('Drop it'), say('wait, keep it')]), false, 'typed after the pick');

  assert.equal(allowed([say('Drop it')]), true);
  assert.equal(allowed([say('Drop it\n\nNobody uses it.')]), true, 'with a note');
});

test('"Drop it" cuts only a part the question names whole', (t) => {
  const allowed = cutQuestion(t);
  const about = (title, body) => allowed([say('Drop it')], { title, body });
  assert.deepEqual(['Drop body?', 'Drop details?', 'Drop detail-row?', 'Drop --detail?', 'Drop /detail?'].filter((title) => about(title, 'x')), []);
  assert.equal(about('Drop two fields?', 'Leave out `detail` and `body`.'), true, 'in the body');
});

test('a third option allows no cut', (t) => {
  const allowed = cutQuestion(t);
  assert.equal(allowed([say('Build it later')], { options: ['Build it as signed', 'Drop it', 'Build it later'] }), false);
});

test('"Build it as signed" picked over a recommended "Drop it" allows no cut', (t) => {
  const allowed = cutQuestion(t);
  assert.equal(allowed([say('Build it as signed')], { recommended: 'Drop it' }), false);
  const noted = 'Drop it\n\nas proposed';
  assert.equal(allowed([say('Assume the default')], { options: ['Drop it', noted], recommended: noted, blocking: true }), false, 'a default that reads as the pick');
});

test('a reopened question allows no cut until it is answered again', (t) => {
  const allowed = cutQuestion(t);
  const drop = say('Drop it');
  assert.equal(allowed([drop, closeItem]), true, 'closed by the user, the pick stands');
  assert.equal(allowed([drop, resolve]), true, 'closed by the pilot, the pick stands');

  assert.equal(allowed([drop, closeItem, reopenItem]), false, 'the user closed it and reopened it');
  assert.equal(allowed([drop, resolve, reopenItem]), false, 'the user reopened the close of the pilot');
  assert.equal(allowed([drop, closeItem, reopenItem, closeItem]), false, 'closed again by the user, unanswered');
  assert.equal(allowed([drop, closeItem, reopenItem, resolve]), false, 'closed again by the pilot, unanswered');
  assert.equal(allowed([drop, resolve, reopenItem, closeItem]), false, 'the pilot closed it, then the user, unanswered');

  assert.equal(allowed([drop, closeItem, reopenItem, drop]), true, 'answered again');
});

test('a plan or a store that cannot be read stops the slice, and a plan signed before drops were checked does not', (t) => {
  const { deck, work, at, slice, refused } = pictureRun(t);
  const run = at(path.join(work, 'docs', 'design', 'x'));
  run.write({ 'slices/S1.md': cutSlice });
  const gone = 'f'.repeat(40);
  const plan = { artefact: 'docs/design/x/architecture.md', sha: gone };
  run.ticket({ ...plan, signed: { sha: gone } });
  refused(/the signed plan cannot be read \(.+\): repair it and run again/);
  const record = path.join(work, 'docs', 'design', 'x', 'run.json');
  const named = JSON.parse(fs.readFileSync(record, 'utf8'));
  fs.writeFileSync(record, JSON.stringify({ ...named, ticket: 'itm_ffffffffffff' }));
  refused(/the ticket itm_ffffffffffff is not in the deck's store/);

  const good = process.env.PILOT_DECK_DIR;
  process.env.PILOT_DECK_DIR = path.join(deck, 'broken');
  fs.mkdirSync(process.env.PILOT_DECK_DIR);
  fs.writeFileSync(path.join(process.env.PILOT_DECK_DIR, 'deck.json'), '{"items": [');
  refused(/the deck's store cannot be read/);
  assert.deepEqual(fs.readdirSync(process.env.PILOT_DECK_DIR), ['deck.json'], 'and it is left as it was');
  process.env.PILOT_DECK_DIR = good;

  run.ticket(plan);
  const done = slice();
  assert.equal(done.ok, true, done.line);
});
