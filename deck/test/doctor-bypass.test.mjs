/** bypass-opt-in S2 (spec 7): the doctor's opt-in row names every opted-in repository and never fails. Temp homes. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { bypassedRepos, repoToplevel, setBypass } from '../../scripts/bypass.mjs';
import { aRepo, aTemp, theFile } from '../../scripts/test/bypass-fixture.mjs';
import { bypassRow } from '../doctor-bypass.mjs';

test('the row names both keys of a two-repo file, in file order', (t) => {
  const home = aTemp(t, 'pilot-doctor-bypass-home-');
  const first = aRepo(t);
  const second = aRepo(t);
  setBypass(first, true, { home });
  setBypass(second, true, { home });

  assert.deepEqual(bypassedRepos({ home }), [repoToplevel(first), repoToplevel(second)]);
  assert.deepEqual(bypassRow({ home }), { name: 'bypass opt-ins', verdict: 'pass', detail: `${repoToplevel(first)}, ${repoToplevel(second)}`, steps: [] });
});

test('the row reads `none` for no file and an emptied one, `unreadable` for a file that cannot be parsed, and passes', (t) => {
  const home = aTemp(t, 'pilot-doctor-bypass-home-');
  const none = { name: 'bypass opt-ins', verdict: 'pass', detail: 'none', steps: [] };

  assert.deepEqual(bypassRow({ home }), none, 'no file');
  const repo = aRepo(t);
  setBypass(repo, true, { home });
  setBypass(repo, false, { home });
  assert.deepEqual(bypassRow({ home }), none, 'every opt-in reverted');
  fs.writeFileSync(theFile(home), '{ not json');
  assert.deepEqual(bypassRow({ home }), { ...none, detail: 'unreadable' }, 'not JSON');
  assert.deepEqual(bypassRow({ home, cwd: repo }), { ...none, detail: 'unreadable' }, 'not JSON, inside a repo: no step claims a state');
});

test('the row names this repository: on with the command that reverts it, off with the one that opts in, none outside a repo', (t) => {
  const home = aTemp(t, 'pilot-doctor-bypass-home-');
  const on = aRepo(t);
  const off = aRepo(t);
  const outside = aTemp(t, 'pilot-doctor-bypass-outside-');
  setBypass(on, true, { home });

  assert.deepEqual(bypassRow({ home, cwd: on }).steps, ['this repository: on; pilot bypass off reverts it']);
  assert.deepEqual(bypassRow({ home, cwd: path.join(on, 'sub', 'deeper') }).steps, ['this repository: on; pilot bypass off reverts it'], 'a subdirectory');
  assert.deepEqual(bypassRow({ home, cwd: off }).steps, ['this repository: off; pilot bypass on, typed in a terminal, opts it in']);
  assert.deepEqual(bypassRow({ home, cwd: outside }).steps, []);
  assert.equal(bypassRow({ home, cwd: off }).detail, repoToplevel(on), 'detail unchanged');
});
