/**
 * S3 of fewest-user-steps (spec 4; architecture §2, §5 L3): the pilot strikes a recorded human step with a
 * reason. The step keeps its number on the record, never reaches the Human steps thread, and the closing
 * report lists it with its why. Only the pilot strikes. Every test takes its own store (`tempDeck`).
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

import { tempDeck } from '../testUtils.mjs';

const { RunRefusal, withHumanStep } = await import('../runs.mjs');
const { closingReportOf, stepsOf } = await import('../closing-report.mjs');
const { KIND_REPORT } = await import('../items.mjs');
const { listItems, postItem, recordFor, registerRun, setSlices } = await import('../store.mjs');
const { callTool } = await import('../server.mjs');
const { renderThreadPage } = await import('../ui/render.mjs');

const REPO = path.join('D:', 'work', 'pilot');
const SLUG = 'a-feature';
const THREE = [{ text: 'Set the key in Vercel' }, { text: 'Rotate the old key' }, { text: 'Tell the team' }];
const GATE = { landing: { state: 'landed', sha: '1a2b3c4', line: 'main gets pilot: #600' } };
const MAIN = 'Merge #600 with a merge commit, when you want main to have it.';

/** `deck_status` on `run`'s record, with `extra`. */
const status = (run, extra) => callTool('deck_status', { run: run.id, slug: SLUG, slices: [], ...extra });

/** A run whose record holds the three steps of `THREE`. */
function aRun() {
  const run = registerRun({ repo: REPO, pid: process.pid });
  for (const { text } of THREE) setSlices(run.id, [], undefined, { slug: SLUG, step: text });
  return run;
}

test('a strike marks the step and keeps its number', () => {
  const { humanSteps } = withHumanStep({ slug: SLUG }, THREE, undefined, { step: 2, why: 'the slice that needed it was dropped' });

  assert.deepEqual(humanSteps, [
    { text: 'Set the key in Vercel' },
    { text: 'Rotate the old key', struck: 'the slice that needed it was dropped' },
    { text: 'Tell the team' },
  ]);
  assert.equal(humanSteps[2].text, 'Tell the team', 'step 3 is still the third');
  assert.throws(() => withHumanStep({ slug: SLUG }, humanSteps, undefined, { step: 2, why: 'again' }), RunRefusal, 'a second strike of 2');
  for (const step of [0, 4, 1.5, '2', undefined]) {
    assert.throws(() => withHumanStep({ slug: SLUG }, THREE, undefined, { step, why: 'no such step' }), RunRefusal, JSON.stringify(step));
  }
  assert.throws(() => withHumanStep({ slug: SLUG }, THREE, undefined, 'step 2'), RunRefusal, 'a strike that is not an object');
  assert.throws(() => withHumanStep(null, THREE, undefined, { step: 2, why: 'x' }), RunRefusal, 'a strike with no slug has no record');
});

test('a struck step never reaches the thread', () => {
  const record = { slug: SLUG, humanSteps: [THREE[0], { ...THREE[1], struck: 'not needed' }, THREE[2]] };

  assert.deepEqual(stepsOf(record, GATE).map((step) => step.text), [MAIN, 'Set the key in Vercel', 'Tell the team']);

  // 21 recorded, 2 struck: 19 unstruck fit beside the main-PR step, so nothing folds into a pointer.
  const many = Array.from({ length: 21 }, (_, i) => ({ text: `step ${i + 1}`, ...(i < 2 ? { struck: 'gone' } : {}) }));
  const steps = stepsOf({ slug: SLUG, humanSteps: many }, GATE).map((step) => step.text);
  assert.equal(steps.length, 20);
  assert.equal(steps[1], 'step 3');
  assert.equal(steps[19], 'step 21');
});

test('the report lists each strike with its why', () => {
  const record = { slug: SLUG, humanSteps: [THREE[0], { ...THREE[1], struck: 'the slice that needed it was dropped' }, THREE[2]] };
  const { body } = closingReportOf(record, GATE, []);
  assert.ok(body.includes('Steps struck:\n- Rotate the old key: the slice that needed it was dropped'), body);

  const none = closingReportOf({ slug: SLUG, humanSteps: THREE }, GATE, []).body;
  assert.ok(none.includes('Steps struck:\n- none'), none);
});

test('the tool takes a strike', (t) => {
  tempDeck(t);
  const run = aRun();

  status(run, { strike: { step: 2, why: 'the slice that needed it was dropped' } });
  assert.equal(recordFor(REPO).humanSteps[1].struck, 'the slice that needed it was dropped');
  assert.equal(recordFor(REPO).humanSteps.length, 3, 'no step deleted');

  const before = recordFor(REPO);
  const token = `ghp_${'a1B2c3D4e5'.repeat(4)}`;
  for (const why of [`leaked ${token}`, 'x'.repeat(301), 'one line\nand another', '', '   ', 7]) {
    assert.throws(() => status(run, { strike: { step: 3, why } }), (err) => err.name === 'DeckRefusal', JSON.stringify(why).slice(0, 40));
  }
  assert.deepEqual(recordFor(REPO), before, 'the record is unchanged');
});

test('only the pilot strikes', (t) => {
  tempDeck(t);
  const run = aRun();
  const before = recordFor(REPO);

  for (const author of ['pilot:pilot-qa', 'pilot:pilot-architect', 'pilot:pilot-implementer']) {
    assert.throws(
      () => status(run, { author, strike: { step: 1, why: 'not needed' } }),
      (err) => err.name === 'DeckRefusal' && err.message.includes('strike'),
      author,
    );
  }
  assert.deepEqual(recordFor(REPO), before, 'the record is unchanged');

  status(run, { author: 'pilot:pilot', strike: { step: 1, why: 'not needed' } });
  assert.equal(recordFor(REPO).humanSteps[0].struck, 'not needed');
});

test('a why is drawn as text', (t) => {
  tempDeck(t);
  const record = { slug: SLUG, humanSteps: [{ text: 'Rotate the old key', struck: '<b>x</b>' }] };
  const { title, body } = closingReportOf(record, GATE, []);
  assert.ok(body.includes('- Rotate the old key: <b>x</b>'), body);

  const report = postItem({ kind: KIND_REPORT, title, body, repo: REPO });
  const html = renderThreadPage(report, listItems());
  assert.ok(html.includes('&lt;b&gt;x&lt;/b&gt;'), 'the why is escaped');
  assert.ok(!html.includes('<b>x</b>'), 'never drawn as markup');
});
