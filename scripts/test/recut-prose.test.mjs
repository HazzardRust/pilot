/**
 * The re-cut and the drain in the crew's prose (never-stuck S6, spec 16; L2-L7).
 * One-line pins: each names a deck verb or line the agent acts on, never a sentence's wording.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { measure, pinned, pinsOf } from '../measure-prompt.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('pins hold', async () => {
  const shares = pinned(await measure({ root: ROOT }), pinsOf(ROOT));
  for (const name of ['pilot', 'pilot-architect']) {
    const share = shares.find((r) => r.agent === name);
    assert.ok(share?.pin, `${name} has a pin`);
    assert.ok(share.headroom >= 0, `${name}: own share ${share.own} over its pin ${share.pin}`);
  }
});
