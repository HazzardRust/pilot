/** bypass-discoverable S1 (spec 2, 5, 6): the bypass hint and its once-told marker. Homes, logs and repos are temp. */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { bypassHint, recordHint } from '../bypass.mjs';
import { aRepo, aTemp } from './bypass-fixture.mjs';

test('a never-told repo gets the hint once per pathway', (t) => {
  const home = aTemp(t, 'pilot-hint-home-');
  const logDir = aTemp(t, 'pilot-hint-log-');
  const repo = aRepo(t);

  const first = bypassHint(repo, 'start', { home, logDir });
  assert.match(first, /pilot bypass on/);
  recordHint(repo, 'start', { home });

  assert.equal(bypassHint(repo, 'start', { home, logDir }), null, 'start is told');
  assert.match(bypassHint(repo, 'blocked', { home, logDir }), /pilot bypass on/, 'blocked is its own pathway (A1)');
});
