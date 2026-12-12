/**
 * The Suite proof and the CI proof (gate-tooling S3; spec 4, 9; L1, L4, L5, L9, L11): `Fixes: <check>: suite`
 * integrates when the repository's full test command fails at the tip and the integrate gate, full and never
 * reused, passes on the merge; `Fixes: <check>: ci` when the host shows `<check>` passed on the slice tip's sha,
 * a changed CI file needing a review naming it. The sha proved is the sha merged.
 */

// The fixture seam imports fake-home.mjs first: a home nobody passes is a temp dir.
import { gitFixture } from './lib/git-fixture.mjs';
import { seed } from './lib/seed.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const { integrate, runTests } = await import('../integrate.mjs');
const { githubHost } = await import('../../deck/host-github.mjs');
const { ACCEPTED } = await import('../fix-proof.mjs');
const TAIL = `; ${ACCEPTED}; nothing merged or pushed`;

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }).trim();

const CHECK = 'gate (ubuntu-latest)';
const WORKFLOW = '.github/workflows/x.yml';

/** Appends its argv to the file S3_COUNT names, then passes only where lib's value is 2. */
const COUNT = [
  "import fs from 'node:fs';",
  "import { value } from './lib.mjs';",
  "fs.appendFileSync(process.env.S3_COUNT, `${process.argv.slice(2).join(' ')}\\n`);",
  "console.log(`ℹ pass ${value === 2 ? 1 : 0}`);",
  "console.log(`ℹ fail ${value === 2 ? 0 : 1}`);",
  'process.exit(value === 2 ? 0 : 1);',
  '',
].join('\n');
const PACKAGE = `${JSON.stringify({ name: 's3', private: true, scripts: { test: 'node count.mjs full', 'test:changed': 'node count.mjs changed' } }, null, 2)}\n`;
const lib = (n) => `export const value = ${n};\n`;

/**
 * A bare origin and a clone on `feat/x`, lib at `tipValue`; `slice/fix` sets lib to 2 (and `extra` files);
 * `slice/later` is one commit past it. S3_COUNT names a scratch file; `started()` reads its lines.
 */
function scratch(t, { tipValue = 1, extra = {} } = {}) {
  const repos = gitFixture(t, `fix-proof-suite-ci:${tipValue}:${Object.keys(extra).join(',')}`, (root) => {
    const work = path.join(root, 'work');
    const { origin, sha } = seed(root, [
      { branch: 'feat/x', files: { 'package.json': PACKAGE, 'count.mjs': COUNT, 'lib.mjs': lib(tipValue) }, message: 'base' },
      { branch: 'slice/fix', files: { 'lib.mjs': lib(2), ...extra }, message: 'the fix' },
      { branch: 'slice/later', files: { 'later.txt': 'later\n' }, message: 'pushed after the read' },
    ], { main: 'feat/x', pilot: 'feat/x' });
    git(root, 'clone', '-q', '-b', 'feat/x', origin, work);
    return { origin, work, root, tip: sha['feat/x'], slice: sha['slice/fix'], later: sha['slice/later'] };
  });
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-fix-proof-suite-ci-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const file = path.join(home, 'count.txt');
  process.env.S3_COUNT = file;
  const started = () => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean) : []);
  return { ...repos, home, started, reset: () => fs.rmSync(file, { force: true }) };
}

/** A host whose tip has CHECK failed and whose slice tip answers `atSlice(sha)`. */
const hostWith = (tip, atSlice = () => []) => ({
  ...githubHost((args) => (args[0] === 'pr' && args[1] === 'view' ? JSON.stringify({ mergeable: 'MERGEABLE' }) : args[0] === 'pr' ? '[]' : 'me\n')),
  checks: (sha) => (sha === tip ? [{ name: CHECK, outcome: 'fail' }] : atSlice(sha)),
});
const passing = `node -e "console.log('ℹ pass 3'); console.log('ℹ fail 0')"`;

test('a suite-red tip takes a suite fix', (t) => {
  const s = scratch(t);

  const result = integrate('slice/fix', { cwd: s.work, install: () => {}, host: hostWith(s.tip), trailers: [`Fixes: ${CHECK}: suite`] });

  assert.equal(result.ok, true, result.line);
  assert.ok(result.line.endsWith(`; fixes ${CHECK} (suite red at ${s.tip.slice(0, 7)}, green on merge)`), result.line);
  assert.equal(git(s.origin, 'rev-parse', 'feat/x'), git(s.work, 'rev-parse', 'HEAD'), "origin's feat moved");
});

test('a suite green at the tip is refused', (t) => {
  const s = scratch(t, { tipValue: 2 });

  const result = integrate('slice/fix', { cwd: s.work, install: () => {}, host: hostWith(s.tip), trailers: [`Fixes: ${CHECK}: suite`] });

  assert.equal(result.ok, false);
  assert.equal(result.line, `NOT integrated slice/fix: Fixes: suite passes at ${s.tip.slice(0, 7)}${TAIL}`);
  assert.equal(git(s.origin, 'rev-parse', 'feat/x'), s.tip, 'nothing pushed');
});

// S3-a1: a slice that edits the suite's own command edits the experiment, as a CI file does.
test('a suite fix that edits package.json needs the review stand-in', (t) => {
  const s = scratch(t, { extra: { 'package.json': PACKAGE.replace('"s3"', '"s3-fixed"') } });
  const installs = [];
  const fix = (review) => integrate('slice/fix', { cwd: s.work, install: (dir) => installs.push(dir), host: hostWith(s.tip), trailers: [`Fixes: ${CHECK}: suite`, review] });

  const refused = fix('Reviewed-by: pilot:security-reviewer: approve');

  assert.equal(refused.ok, false);
  assert.equal(refused.line, `NOT integrated slice/fix: Fixes: the slice changes package.json and no "Reviewed-by: <reviewer>: <verdict>" names it${TAIL}`);
  assert.deepEqual(s.started(), [], 'no suite run');
  assert.deepEqual(installs, [], 'no install: refused before any process starts');
  assert.equal(git(s.origin, 'rev-parse', 'feat/x'), s.tip, 'nothing pushed');

  const reviewed = fix('Reviewed-by: pilot:security-reviewer: approve; package.json keeps the full test script');

  assert.equal(reviewed.ok, true, reviewed.line);
});

test("a suite fix's merge gate is full", (t) => {
  const s = scratch(t);
  // The implementer's gate in a slice clone writes a green row for the merge's exact tree, as reuse wants.
  const clone = path.join(s.root, `slice-${process.hrtime.bigint()}`);
  git(s.root, 'clone', '-q', '-b', 'slice/fix', s.origin, clone);
  assert.equal(runTests(clone, `npm run test:changed -- --since=${s.tip}`, { label: 'gate', where: 'implementer', since: s.tip, home: s.home, slot: false }).status, 0);
  s.reset();

  const result = integrate('slice/fix', { cwd: s.work, home: s.home, install: () => {}, host: hostWith(s.tip), trailers: [`Fixes: ${CHECK}: suite`] });

  assert.equal(result.ok, true, result.line);
  assert.doesNotMatch(result.line, /tests reused/);
  assert.deepEqual(s.started(), ['full', 'full'], 'the full command at the tip and on the merge, no selection');
});

test('a ci fix needs its check passed on the slice tip', async (t) => {
  await t.test('passed', (t) => {
    const s = scratch(t);
    const asked = [];
    const host = hostWith(s.tip, (sha) => (asked.push(sha), [{ name: CHECK, outcome: 'pass' }]));

    const result = integrate('slice/fix', { cwd: s.work, test: passing, install: () => {}, host, trailers: [`Fixes: ${CHECK}: ci`] });

    assert.equal(result.ok, true, result.line);
    assert.ok(result.line.endsWith(`; fixes ${CHECK} (ci green at ${s.slice.slice(0, 7)})`), result.line);
    assert.ok(asked.includes(s.slice), 'the slice tip sha is read');
  });
  for (const [name, answer, why] of [
    ['pending', [{ name: CHECK, outcome: 'pending' }], `${CHECK} is pending at`],
    ['absent', [{ name: 'other', outcome: 'pass' }], `${CHECK} has not run at`],
    ['failed', [{ name: CHECK, outcome: 'pass' }, { name: CHECK, outcome: 'fail' }], `${CHECK} failed at`],
  ]) {
    await t.test(name, (t) => {
      const s = scratch(t);

      const result = integrate('slice/fix', { cwd: s.work, test: passing, install: () => {}, host: hostWith(s.tip, () => answer), trailers: [`Fixes: ${CHECK}: ci`] });

      assert.equal(result.ok, false);
      assert.equal(result.line, `NOT integrated slice/fix: Fixes: ${why} ${s.slice.slice(0, 7)}${TAIL}`);
      assert.equal(git(s.work, 'rev-parse', 'HEAD'), s.tip, 'nothing merged');
      assert.equal(git(s.origin, 'rev-parse', 'feat/x'), s.tip, 'nothing pushed');
    });
  }
});

test('a ci fix that edits a CI file needs the review stand-in', (t) => {
  const s = scratch(t, { extra: { [WORKFLOW]: 'on: push\n' } });
  const host = hostWith(s.tip, () => [{ name: CHECK, outcome: 'pass' }]);
  const fix = (review) => integrate('slice/fix', { cwd: s.work, test: passing, install: () => {}, host, trailers: [`Fixes: ${CHECK}: ci`, review] });

  const refused = fix('Reviewed-by: pilot:security-reviewer: approve');

  assert.equal(refused.ok, false);
  assert.equal(refused.line, `NOT integrated slice/fix: Fixes: the slice changes ${WORKFLOW} and no "Reviewed-by: <reviewer>: <verdict>" names it${TAIL}`);
  assert.equal(git(s.origin, 'rev-parse', 'feat/x'), s.tip, 'nothing pushed');

  const reviewed = fix(`Reviewed-by: pilot:security-reviewer: approve; ${WORKFLOW} runs the same jobs`);

  assert.equal(reviewed.ok, true, reviewed.line);
});

test('the proved sha is the merged sha', (t) => {
  const s = scratch(t);
  // The slice branch moves on between the host read and the merge.
  const host = hostWith(s.tip, (sha) => {
    if (sha === s.slice) git(s.work, 'update-ref', 'refs/remotes/origin/slice/fix', s.later);
    return [{ name: CHECK, outcome: 'pass' }];
  });

  const result = integrate('slice/fix', { cwd: s.work, test: passing, install: () => {}, host, trailers: [`Fixes: ${CHECK}: ci`] });

  assert.equal(result.ok, true, result.line);
  assert.equal(git(s.origin, 'rev-parse', 'feat/x^2'), s.slice, 'the merged commit is the one proved');
});
