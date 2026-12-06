/**
 * smaller-start-prompt S8 (spec 10): `pilot timings` says its usage and exits 1 on a bad flag, and says
 * so, exiting 0, when the directory holds no run record with both a Gate 1 press and a gate2 post.
 */
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'timings-'));
process.env.PILOT_DECK_DIR = scratch;
const { main } = await import('../timings.mjs');

const sink = () => ({ text: '', write(chunk) { this.text += chunk; } });

after(() => fs.rmSync(scratch, { recursive: true, force: true }));

test('a flag it does not know is refused with the usage line and exit 1', () => {
  const out = sink();
  const err = sink();
  assert.equal(main(['--bogus'], { cwd: scratch, out, err }), 1);
  assert.equal(out.text, '');
  assert.match(err.text, /^pilot timings: .*--bogus/);
  assert.match(err.text, /usage: pilot timings \[--repo <dir>\]\n$/);
});

test('a directory with no run record says so and exits 0', () => {
  const out = sink();
  const err = sink();
  assert.equal(main(['--repo', scratch], { cwd: scratch, out, err }), 0);
  assert.equal(err.text, '');
  assert.match(out.text, /no run record in .* holds both a Gate 1 press and a gate2 post\n$/);
});
