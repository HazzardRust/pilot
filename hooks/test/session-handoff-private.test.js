/**
 * private-run-files S10 (spec 3): a cleared session is told where a private plan is. The yellow lane's start text
 * names the plan's folder and version for a private plan, and reads as before for an old-style one.
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const os = require('node:os');

const { yellowNotice } = require('../session-handoff.js');

const DIR = path.join(os.tmpdir(), 'pilot-s10', 'plans', 'repo-abc', 'pears');
const VERSION = '0123456789abcdef0123456789abcdef01234567';

const head = (plan) => ({
  ticket: { id: 'itm_yellow000001', title: 'Pears' },
  plan: { branch: 'feat/pears', sha: 'abc1234', sliceCount: 2, ...plan },
  record: { next: 'Spawn S2.' },
});

const savedOf = (text) => JSON.parse(text.slice(text.indexOf('--- begin yellow ---\n') + '--- begin yellow ---\n'.length, text.indexOf('\n--- end yellow ---')));

test('a cleared session is told the folder and version of a private plan', () => {
  const text = yellowNotice(head({ artefact: 'plans/pears/architecture.md', planVersion: VERSION, dir: DIR }), null);
  assert.deepEqual(savedOf(text).plan, { artefact: 'plans/pears/architecture.md', branch: 'feat/pears', sha: 'abc1234', sliceCount: 2, planVersion: VERSION, dir: DIR });
  assert.match(text, /private.*`plan\.dir`.*`plan\.planVersion`/);
  assert.ok(!text.slice(0, text.indexOf('--- begin yellow ---')).includes(DIR), 'the folder stays inside the fence');
});

test('an old-style plan reads as before, whatever the deck adds', () => {
  const plain = yellowNotice(head({ artefact: 'docs/design/pears/architecture.md' }), null);
  const served = yellowNotice(head({ artefact: 'docs/design/pears/architecture.md', dir: DIR }), null);
  assert.equal(served, plain);
  assert.deepEqual(savedOf(plain).plan, { artefact: 'docs/design/pears/architecture.md', branch: 'feat/pears', sha: 'abc1234', sliceCount: 2 });
  assert.doesNotMatch(plain, /private/);
});
