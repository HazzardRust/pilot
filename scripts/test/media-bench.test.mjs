/**
 * deck-media S9: `benchMedia` seeds a scratch copy of a store with generated media and times the deck's routes on it.
 * The tiny store is made by the deck's own `postItem` in a child process, so its shape is the real writer's.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { benchMedia, summary } from '../media-bench.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const PER_MEDIA_BYTES = 300; // the budget one descriptor may add to deck.json (deck-media spec 6)
const MEDIA = 50;

describe('media-bench', () => {
  let store;

  before(() => {
    store = fs.mkdtempSync(path.join(os.tmpdir(), 'media-bench-test-'));
    const poster = `import { postItem } from ${JSON.stringify(pathToFileURL(path.join(ROOT, 'deck', 'store-items.mjs')).href)};
      for (const title of ['First thread', 'Second thread']) postItem({ kind: 'question', title, body: 'A body.', author: 'pilot', repo: '@home/bench' });`;
    execFileSync(process.execPath, ['--input-type=module', '-e', poster], { env: { ...process.env, PILOT_DECK_DIR: store }, stdio: 'pipe' });
  });

  after(() => fs.rmSync(store, { recursive: true, force: true }));

  it('seeding adds files, not store bytes', async () => {
    const none = await benchMedia({ store, media: 0, runs: 3 });
    const some = await benchMedia({ store, media: MEDIA, runs: 3 });
    assert.ok(some.storeBytes - none.storeBytes <= MEDIA * PER_MEDIA_BYTES, `${MEDIA} media added ${some.storeBytes - none.storeBytes} bytes to deck.json`);
    assert.ok(some.storeBytes > none.storeBytes, 'the descriptors are in the store');
  });

  it('the bench reports what it promises', async () => {
    const found = await benchMedia({ store, media: MEDIA, runs: 5 });
    for (const route of [found.home, found.thread, found.mediaGet]) {
      assert.ok(route.p50 > 0 && Number.isFinite(route.p50), `p50 ${route.p50}`);
      assert.ok(route.p90 >= route.p50, `p90 ${route.p90} under p50 ${route.p50}`);
    }
  });

  it('p50 is the median and p90 the nearest rank', () => {
    assert.deepEqual(summary([5, 1, 3]), { p50: 3, p90: 5 });
    assert.deepEqual(summary([4, 1, 3, 2]), { p50: 2.5, p90: 4 });
    assert.deepEqual(summary(Array.from({ length: 10 }, (_, at) => 10 - at)), { p50: 5.5, p90: 9 });
    assert.deepEqual(summary([7]), { p50: 7, p90: 7 });
  });

  it('the source store is left as it was', async () => {
    const before = fs.readFileSync(path.join(store, 'deck.json'));
    await benchMedia({ store, media: 5, runs: 2 });
    assert.deepEqual(fs.readFileSync(path.join(store, 'deck.json')), before);
    assert.equal(fs.existsSync(path.join(store, 'media')), false);
  });
});
