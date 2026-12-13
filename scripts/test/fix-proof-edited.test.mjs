/**
 * A fix that edits its own Proof test (gate-tooling S2; spec 3; L1, L7; A3): the tip's test red at
 * the tip and the slice's green on the merge integrate only beside a `Reviewed-by:` verdict that names
 * the test's full path and does not start `block`, the review standing in where no experiment can.
 */

import { gitFixture } from './lib/git-fixture.mjs';
import { seed } from './lib/seed.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const { integrate } = await import('../integrate.mjs');
const fixProof = await import('../fix-proof.mjs');
const { githubHost } = await import('../../deck/host-github.mjs');

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

const CHECK = 'gate (ubuntu-latest)';
const FILE = 'test/fix.test.mjs';
const wants = (n) => `import assert from 'node:assert/strict';\nimport { value } from '../lib.mjs';\nassert.equal(value, ${n});\n`;

/** A bare origin and a clone on the red `feat/x`, whose test wants 2 where lib has 1; `slice/fix` sets lib to 3 and the test to want 3. */
function scratchRepos(t) {
  return gitFixture(t, 'fix-proof-edited:scratchRepos', (root) => {
    const work = path.join(root, 'work');
    const { origin, sha } = seed(root, [
      { branch: 'feat/x', files: { 'lib.mjs': 'export const value = 1;\n', [FILE]: wants(2) }, message: 'base' },
      { branch: 'slice/fix', files: { 'lib.mjs': 'export const value = 3;\n', [FILE]: wants(3) }, message: 'the fix and its test' },
    ], { main: 'feat/x', pilot: 'feat/x' });
    git(root, 'clone', '-q', '-b', 'feat/x', origin, work);
    return { origin, work, tip: sha['feat/x'] };
  });
}

const passing = `node -e "console.log('ℹ pass 3'); console.log('ℹ fail 0')"`;
const red = { ...githubHost((args) => (args[0] === 'pr' ? '[]' : 'me\n')), checks: () => [{ name: CHECK, outcome: 'fail' }] };
const fix = (work, review) => integrate('slice/fix', { cwd: work, test: passing, install: () => {}, host: red, trailers: [`Fixes: ${CHECK}: ${FILE}`, review] });

test('an edited test lands with a review naming it', (t) => {
  const { origin, work, tip } = scratchRepos(t);

  const result = fix(work, `Reviewed-by: pilot:typescript-reviewer: approve; ${FILE} allowlist corrected`);

  assert.equal(result.ok, true, result.line);
  assert.ok(result.line.endsWith(`; fixes ${CHECK} (${FILE} red at ${tip.slice(0, 7)}, green on merge (edited, reviewed))`), result.line);
  assert.equal(git(origin, 'rev-parse', 'feat/x'), git(work, 'rev-parse', 'HEAD'), "origin's feat moved");
});

test('an edited test without the review is refused', (t) => {
  const { origin, work, tip } = scratchRepos(t);

  const result = fix(work, 'Reviewed-by: pilot:typescript-reviewer: approve');

  assert.equal(result.ok, false);
  assert.match(result.line, /^NOT integrated slice\/fix: Fixes: the slice changes test\/fix\.test\.mjs and no "Reviewed-by: <reviewer>: <verdict>" names it; accepted: .*; not pushed/, result.line);
  assert.equal(git(work, 'rev-parse', 'HEAD'), tip, 'the merge in hand is undone');
  assert.equal(git(origin, 'rev-parse', 'feat/x'), tip, 'nothing pushed');
});

test('an edited test whose naming review blocks is refused saying so', (t) => {
  const { origin, work, tip } = scratchRepos(t);

  const result = fix(work, `Reviewed-by: pilot:security-reviewer: block: ${FILE} drops an assertion`);

  assert.equal(result.ok, false);
  assert.match(result.line, /^NOT integrated slice\/fix: Fixes: the slice changes test\/fix\.test\.mjs and a "Reviewed-by" naming it blocks; accepted: .*; not pushed/, result.line);
  assert.equal(git(origin, 'rev-parse', 'feat/x'), tip, 'nothing pushed');
});

test('a blocking review is no stand-in', () => {
  const { reviewStandIn } = fixProof;
  const approve = `Reviewed-by: pilot:typescript-reviewer: approve; ${FILE} allowlist corrected`;

  assert.equal(reviewStandIn([`Reviewed-by: pilot:security-reviewer: block: ${FILE} drops an assertion`], FILE), null);
  assert.equal(reviewStandIn([`Reviewed-by: pilot:security-reviewer: Block; ${FILE} drops an assertion`], FILE), null, 'any case');
  assert.equal(reviewStandIn([approve], FILE), approve);
  // A block naming the file vetoes, whatever approves beside it.
  assert.equal(reviewStandIn([`Reviewed-by: pilot:security-reviewer: block: ${FILE} drops an assertion`, approve], FILE), null);
  assert.equal(reviewStandIn([`Reviewed-by: approve ${FILE}`, 'Reviewed-by: pilot:typescript-reviewer: '], FILE), null, 'no verdict');
  // The full path, never a basename or a longer path holding it.
  assert.equal(reviewStandIn(['Reviewed-by: pilot:typescript-reviewer: approve; fix.test.mjs corrected'], FILE), null);
  assert.equal(reviewStandIn([`Reviewed-by: pilot:typescript-reviewer: approve; scripts/${FILE} corrected`], FILE), null);
  assert.equal(reviewStandIn([`Reviewed-by: pilot:typescript-reviewer: approve; ${FILE}.bak corrected`], FILE), null);
  // A name in the reviewer slot or another trailer is no verdict.
  assert.equal(reviewStandIn([`Reviewed-by: ${FILE}: approve`, `Evidence: B1 test: ${FILE} green`], FILE), null);
  assert.equal(reviewStandIn([], FILE), null);
});
