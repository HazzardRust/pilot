/** bypass-opt-in S2 (spec 7): the doctor's opt-in row names every opted-in repository and never fails. Temp homes. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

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
  assert.deepEqual(bypassRow({ home }), { name: 'bypass opt-ins', verdict: 'pass', detail: `${repoToplevel(first)}, ${repoToplevel(second)}` });
});

test('the row reads `none` for no file and an emptied one, `unreadable` for a file that cannot be parsed, and passes', (t) => {
  const home = aTemp(t, 'pilot-doctor-bypass-home-');
  const none = { name: 'bypass opt-ins', verdict: 'pass', detail: 'none' };

  assert.deepEqual(bypassRow({ home }), none, 'no file');
  const repo = aRepo(t);
  setBypass(repo, true, { home });
  setBypass(repo, false, { home });
  assert.deepEqual(bypassRow({ home }), none, 'every opt-in reverted');
  fs.writeFileSync(theFile(home), '{ not json');
  assert.deepEqual(bypassRow({ home }), { ...none, detail: 'unreadable' }, 'not JSON');
});
