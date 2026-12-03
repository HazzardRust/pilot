/**
 * Slice S5 of process-records: health names the store directory the daemon serves, so a
 * resumed QA can tell its own scratch deck from any other (spec 6). Under `--scratch` the
 * `root` is the installed plugin, never QA's worktree, so `dir` is what tells decks apart.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { healthOf } from '../health.mjs';
import { storeDir } from '../store.mjs';
import { tempDeck } from '../testUtils.mjs';

test("health names the daemon's store directory", (t) => {
  tempDeck(t);
  const { dir } = healthOf();
  assert.equal(dir, storeDir());
  assert.ok(dir.length > 0);
});
