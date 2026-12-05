/** bypass-opt-in S2 (spec 7): the doctor's opt-in row names every opted-in repository and never fails. Temp homes. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { BYPASS_FILE, bypassedRepos, repoKey, setBypass } from '../../scripts/bypass.mjs';
import { bypassRow } from '../doctor-bypass.mjs';

/** A temp directory of the test's own, removed after it. */
const aTemp = (t, prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};

/** A real git repository, removed after the test. */
const aRepo = (t) => {
  const dir = aTemp(t, 'pilot-doctor-bypass-repo-');
  const init = spawnSync('git', ['init', '-q', dir], { encoding: 'utf8', windowsHide: true });
  assert.equal(init.status, 0, init.stderr);
  return dir;
};

test('the row names both keys of a two-repo file, in file order', (t) => {
  const home = aTemp(t, 'pilot-doctor-bypass-home-');
  const first = aRepo(t);
  const second = aRepo(t);
  setBypass(first, true, { home });
  setBypass(second, true, { home });

  assert.deepEqual(bypassedRepos({ home }), [repoKey(first), repoKey(second)]);
  assert.deepEqual(bypassRow({ home }), { name: 'bypass opt-ins', verdict: 'pass', detail: `${repoKey(first)}, ${repoKey(second)}` });
});

test('the row reads `none` for no file, an unreadable file and an emptied one, and passes', (t) => {
  const home = aTemp(t, 'pilot-doctor-bypass-home-');
  const none = { name: 'bypass opt-ins', verdict: 'pass', detail: 'none' };

  assert.deepEqual(bypassRow({ home }), none, 'no file');
  const repo = aRepo(t);
  setBypass(repo, true, { home });
  setBypass(repo, false, { home });
  assert.deepEqual(bypassRow({ home }), none, 'every opt-in reverted');
  fs.writeFileSync(path.join(home, '.claude', 'pilot', BYPASS_FILE), '{ not json');
  assert.deepEqual(bypassRow({ home }), none, 'not JSON');
});
