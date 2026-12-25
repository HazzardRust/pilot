/**
 * S6 of landing-fixes, land's half: a wait for a gate slot inside a run's own command reaches the landing's clock file
 * once (spec 13; A15).
 */

import './lib/fake-home.mjs';
import { scratch } from './lib/gate-output.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const { landingStep, limitedRun } = await import('../limited-run.mjs');

test('a wait is said once', (t) => {
  const dir = scratch(t);
  const clock = path.join(dir, 'clock');
  fs.writeFileSync(clock, 'testing main\n');
  const file = path.join(dir, 'script.mjs');
  // The first slot is free. The second is held until the third look, by this live process.
  fs.writeFileSync(file, `import fs from 'node:fs';
import { takeSlot } from ${JSON.stringify(new URL('../gate-slots.mjs', import.meta.url).href)};
const { PILOT_CLOCK } = process.env;
const take = (more) => takeSlot({ dir: 'slots', slots: 1, cwd: '.', env: { PILOT_CLOCK }, alive: () => true, ...more }).release();
take();
if (fs.readFileSync(PILOT_CLOCK, 'utf8') !== '') process.exit(1);
fs.writeFileSync('slots/slot-0.json', JSON.stringify({ pid: ${process.pid} }));
let looks = 0;
take({ sleep: () => (looks += 1) === 3 && fs.rmSync('slots/slot-0.json') });
`);
  const fd = fs.openSync(path.join(dir, 'log'), 'w');
  t.after(() => fs.closeSync(fd));

  const { status } = limitedRun(`node "${file}"`, { cwd: dir, env: { ...process.env, PILOT_CLOCK: clock }, fd, limitMs: 60_000 });

  assert.equal(status, 0, 'a slot taken with no wait says nothing');
  assert.equal(fs.readFileSync(clock, 'utf8'), 'testing main\nwaiting\nturn\n');
});

test('a step with no clock, or one that cannot be written, is nothing', (t) => {
  assert.equal(landingStep('turn', {}), undefined);
  assert.equal(landingStep('turn', { PILOT_CLOCK: scratch(t) }), undefined);
});
