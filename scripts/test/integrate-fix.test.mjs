/**
 * A red feature tip takes the one slice that proves it fixes a failed check (red-tip-fix S1; L2-L7): the
 * **Fix claim** `Fixes: <check>: <test file>` is proved by running the **Proof test** itself, red at the tip
 * and green on the merge, never taken on the claim.
 */

import { gitFixture } from './lib/git-fixture.mjs';
import { seed } from './lib/seed.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const { integrate } = await import('../integrate.mjs');
const { ACCEPTED, fixClaim, proveAtTip } = await import('../fix-proof.mjs');
const { githubHost } = await import('../../deck/host-github.mjs');

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

const CHECK = 'gate (ubuntu-latest)';
// The tip's bug: `value` is 1, and its test wants 2.
const FAILING = "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { value } from '../lib.mjs';\ntest('value is 2', () => assert.equal(value, 2));\n";
const PASSING = "import { test } from 'node:test';\ntest('holds', () => {});\n";

/** A bare origin and a clone on the red `feat/x`; `slice/fix` repairs lib.mjs, `slice/gut` empties the Proof test. */
function scratchRepos(t) {
  return gitFixture(t, 'integrate-fix:scratchRepos', (root) => {
    const work = path.join(root, 'work');
    const { origin, sha } = seed(root, [
      { branch: 'feat/x', files: { 'lib.mjs': 'export const value = 1;\n', 'test/fix.test.mjs': FAILING, 'test/ok.test.mjs': PASSING }, message: 'base' },
      { branch: 'slice/fix', files: { 'lib.mjs': 'export const value = 2;\n' }, message: 'the fix' },
      { branch: 'slice/gut', from: 'feat/x', files: { 'test/fix.test.mjs': PASSING }, message: 'a gutted test' },
    ], { main: 'feat/x', pilot: 'feat/x' });
    git(root, 'clone', '-q', '-b', 'feat/x', origin, work);
    return { origin, work, tip: sha['feat/x'] };
  });
}

const passing = `node -e "console.log('ℹ pass 3'); console.log('ℹ fail 0')"`;
/** A host whose one check run is `outcome`; everything else answers as the integrate tests' stub does. */
const hostWith = (name, outcome) => ({ ...githubHost((args) => (args[0] === 'pr' ? '[]' : 'me\n')), checks: () => [{ name, outcome }] });
const red = hostWith(CHECK, 'fail');
const claimOf = (file) => `Fixes: ${CHECK}: ${file}`;

test('a proved fix lands on a red tip', (t) => {
  const { origin, work, tip } = scratchRepos(t);
  const trailers = [claimOf('test/fix.test.mjs'), 'Reviewed-by: pilot:typescript-reviewer: approve', 'Evidence: B1 test: green'];

  const result = integrate('slice/fix', { cwd: work, test: passing, install: () => {}, host: red, trailers });

  assert.equal(result.ok, true, result.line);
  const head = git(work, 'rev-parse', 'HEAD');
  assert.equal(git(origin, 'rev-parse', 'feat/x'), head, "origin's feat moved");
  assert.notEqual(head, tip);
  assert.ok(result.line.endsWith(`; fixes ${CHECK} (test/fix.test.mjs red at ${tip.slice(0, 7)}, green on merge)`), result.line);
  const kept = git(work, 'log', '-1', '--format=%(trailers:only)');
  for (const line of trailers) assert.ok(kept.includes(line), `${line} in ${kept}`);
});

test('a claim whose test passes at the tip is refused', (t) => {
  const { origin, work, tip } = scratchRepos(t);
  const said = { state: 'red', sha: tip, failed: [CHECK], pending: [] };

  const proof = proveAtTip({ cwd: work, git: (args) => git(work, ...args), claim: { check: CHECK, file: 'test/ok.test.mjs' }, said, install: () => {} });
  assert.deepEqual(proof, { ok: false, line: `Fixes: test/ok.test.mjs passes at ${tip.slice(0, 7)}; ${ACCEPTED}` });

  const result = integrate('slice/fix', { cwd: work, test: passing, install: () => {}, host: red, trailers: [claimOf('test/ok.test.mjs')] });
  assert.equal(result.line, `NOT integrated slice/fix: Fixes: test/ok.test.mjs passes at ${tip.slice(0, 7)}; ${ACCEPTED}; nothing merged or pushed`);
  assert.equal(git(work, 'rev-parse', 'HEAD'), tip, 'nothing merged');
  assert.equal(git(origin, 'rev-parse', 'feat/x'), tip, 'nothing pushed');
});

test('a claim outside the bounds is refused', (t) => {
  const { work, tip } = scratchRepos(t);
  fs.writeFileSync(path.join(work, 'test', 'new.test.mjs'), FAILING);
  const said = { state: 'red', sha: tip, failed: [CHECK], pending: [] };
  const prove = (claim) => proveAtTip({ cwd: work, git: (args) => git(work, ...args), claim, said, install: () => assert.fail('no install') });

  const cases = [
    [{ check: CHECK, file: 'test/new.test.mjs' }, /^Fixes: test\/new\.test\.mjs is not tracked at [0-9a-f]{7}$/],
    [{ check: CHECK, file: '../x.test.mjs' }, /^Fixes: \.\.\/x\.test\.mjs has a \.\. segment$/],
    [{ check: CHECK, file: '-e.test.mjs' }, /^Fixes: -e\.test\.mjs starts with -$/],
    [{ check: CHECK, file: 'lib.mjs' }, /^Fixes: lib\.mjs is not a test file$/],
    [{ check: 'lint', file: 'test/fix.test.mjs' }, /^Fixes: lint is not a failed check at [0-9a-f]{7}$/],
    // node --test expands a glob operand, so a pattern would run every file it matches.
    [{ check: CHECK, file: 'test/*.test.mjs' }, /^Fixes: test\/\*\.test\.mjs is not a plain file name$/],
    [{ check: CHECK, file: ':(glob)test/fix.test.mjs' }, /is not a plain file name$/],
  ];
  for (const [claim, why] of cases) {
    const proof = prove(claim);
    assert.equal(proof.ok, false, claim.file);
    assert.ok(proof.line.endsWith(`; ${ACCEPTED}`), proof.line);
    assert.match(proof.line.slice(0, -ACCEPTED.length - 2), why);
  }
});

test('a Proof test edited in the worktree proves nothing at the tip', (t) => {
  const { work, tip } = scratchRepos(t);
  // ok.test.mjs passes as the tip has it; a local edit would make it red.
  fs.writeFileSync(path.join(work, 'test', 'ok.test.mjs'), FAILING);
  const said = { state: 'red', sha: tip, failed: [CHECK], pending: [] };

  const proof = proveAtTip({ cwd: work, git: (args) => git(work, ...args), claim: { check: CHECK, file: 'test/ok.test.mjs' }, said, install: () => {} });

  assert.deepEqual(proof, { ok: false, line: `Fixes: test/ok.test.mjs differs from ${tip.slice(0, 7)} here; ${ACCEPTED}` });
});

test('a Fixes trailer is one check and one test file', () => {
  assert.equal(fixClaim(['Reviewed-by: x: approve']), null);
  assert.deepEqual(fixClaim([`Fixes: a: b: test/x.test.mjs`]), { check: 'a: b', file: 'test/x.test.mjs' });
  assert.throws(() => fixClaim(['Fixes: test/x.test.mjs']), /not "Fixes: <check>: <test file>"/);
  assert.throws(() => fixClaim([claimOf('test/a.test.mjs'), claimOf('test/b.test.mjs')]), (err) => /2 Fixes trailers/.test(err.message) && err.message.endsWith(`; ${ACCEPTED}`));
  // The one wording lists four forms, the last two the file-less proofs.
  assert.equal(ACCEPTED.split(' | ').length, 4);
  assert.deepEqual(ACCEPTED.split(' | ').slice(2), ['suite', 'ci']);
});

test('a malformed claim is refused naming the four forms', (t) => {
  const { origin, work, tip } = scratchRepos(t);

  const result = integrate('slice/fix', { cwd: work, test: passing, install: () => {}, host: red, trailers: ['Fixes: test/fix.test.mjs'] });

  assert.equal(result.line, `NOT integrated slice/fix: the Fixes trailer is not "Fixes: <check>: <test file>"; ${ACCEPTED}; nothing merged or pushed`);
  assert.equal(git(origin, 'rev-parse', 'feat/x'), tip, 'nothing pushed');
});

test('a conflict names its files and leaves the tree at the tip', (t) => {
  const { origin, work, tip } = gitFixture(t, 'integrate-fix:conflict', (root) => {
    const work = path.join(root, 'work');
    const { origin, sha } = seed(root, [
      { branch: 'base', files: { 'a.mjs': '0\n', 'b.mjs': '0\n' }, message: 'base' },
      { branch: 'slice/c', from: 'base', files: { 'a.mjs': 'slice\n', 'b.mjs': 'slice\n' }, message: 'the slice' },
      { branch: 'feat/x', from: 'base', files: { 'a.mjs': 'tip\n', 'b.mjs': 'tip\n' }, message: 'the tip' },
    ], { main: 'feat/x', pilot: 'feat/x' });
    git(root, 'clone', '-q', '-b', 'feat/x', origin, work);
    return { origin, work, tip: sha['feat/x'] };
  });

  const result = integrate('slice/c', { cwd: work, test: passing, install: () => {}, host: hostWith(CHECK, 'pass') });

  assert.match(result.line, /^NOT integrated slice\/c: the merge stopped on a\.mjs, b\.mjs \(/);
  assert.equal(git(work, 'rev-parse', 'HEAD'), tip, 'back at the tip');
  assert.equal(git(work, 'status', '--porcelain'), '', 'nothing left behind');
  assert.equal(git(origin, 'rev-parse', 'feat/x'), tip, 'nothing pushed');
});

test('a slice that edits its Proof test is refused', (t) => {
  const { origin, work, tip } = scratchRepos(t);

  const result = integrate('slice/gut', { cwd: work, test: passing, install: () => {}, host: red, trailers: [claimOf('test/fix.test.mjs')] });

  assert.equal(result.ok, false);
  assert.equal(result.line, `NOT integrated slice/gut: Fixes: the slice changes test/fix.test.mjs and no "Reviewed-by: <reviewer>: <verdict>" names it; ${ACCEPTED}; not pushed`);
  assert.equal(git(work, 'rev-parse', 'HEAD'), tip, 'the merge undone');
  assert.equal(git(work, 'status', '--porcelain'), '', 'nothing left behind');
  assert.equal(git(origin, 'rev-parse', 'feat/x'), tip, 'nothing pushed');
});

test('the tip run has its dependencies', (t) => {
  const { work, tip } = gitFixture(t, 'integrate-fix:withPackage', (root) => {
    const work = path.join(root, 'work');
    // The Proof test leaves ran.txt behind when it runs, then fails.
    const marking = "import { test } from 'node:test';\nimport fs from 'node:fs';\ntest('runs', () => { fs.writeFileSync('ran.txt', ''); throw new Error('red'); });\n";
    const { origin, sha } = seed(root, [{ branch: 'feat/x', files: { 'package.json': '{}\n', 'test/dep.test.mjs': marking }, message: 'base' }]);
    git(root, 'clone', '-q', '-b', 'feat/x', origin, work);
    return { work, tip: sha['feat/x'] };
  });
  const seen = [];
  const install = (cwd) => {
    seen.push(fs.existsSync(path.join(cwd, 'ran.txt')) ? 'install after the run' : 'install before the run');
    fs.mkdirSync(path.join(cwd, 'node_modules'));
  };

  const proof = proveAtTip({ cwd: work, git: (args) => git(work, ...args), claim: { check: CHECK, file: 'test/dep.test.mjs' }, said: { state: 'red', sha: tip, failed: [CHECK] }, install });

  assert.deepEqual(proof, { ok: true, line: `test/dep.test.mjs red at ${tip.slice(0, 7)}` });
  assert.deepEqual(seen, ['install before the run']);
  assert.ok(fs.existsSync(path.join(work, 'ran.txt')), 'the tip run ran');
});
