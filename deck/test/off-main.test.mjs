/**
 * deck-never-blocks S1: a synchronous job runs on a worker thread of its own, so main answers while it
 * runs (spec 1; L1, L2), and one read of the process list answers everyone who asks during it (E3).
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { offMain, readTable } from '../off-main.mjs';
import { DeckRefusal } from '../store-core.mjs';

const JOBS = './test/fixtures/off-main-jobs.mjs';

test('a job leaves main free', async (t) => {
  process.env.OFF_MAIN_TEST = 'set after start';
  t.after(() => delete process.env.OFF_MAIN_TEST);
  let ticks = 0;
  const timer = setInterval(() => (ticks += 1), 20);
  t.after(() => clearInterval(timer));
  const done = await offMain(JOBS, 'block', 500, { deep: [1, 2] });
  assert.deepEqual(done, { answer: { deep: [1, 2] }, env: 'set after start' }, 'the arguments, the answer and the environment cross');
  // 25 ticks fit in 500 ms; a main held for the job has at most the one that was due when it let go.
  assert.ok(ticks >= 5, `main kept ticking through the job, ${ticks} times`);
});

test('a refusal comes back as one', async () => {
  await assert.rejects(offMain(JOBS, 'refuse', 'no such ticket', 409), (err) => {
    assert.ok(err instanceof DeckRefusal);
    assert.equal(err.message, 'no such ticket');
    assert.equal(err.status, 409);
    return true;
  });
  const plainError = (message) => (err) => {
    assert.ok(err instanceof Error && !(err instanceof DeckRefusal), `${err}`);
    assert.match(err.message, message);
    return true;
  };
  await assert.rejects(offMain(JOBS, 'fail', 'git broke'), plainError(/^git broke$/));
  await assert.rejects(offMain(JOBS, 'die'), plainError(/exit code 3/));
  await assert.rejects(offMain(JOBS, 'unsendable'), plainError(/could not be cloned/));
  await assert.rejects(offMain('./test/fixtures/no-such-file.mjs', 'x'), plainError(/no-such-file/));
});

test('one read answers all who ask', async () => {
  const [first, ...others] = await Promise.all([readTable(), readTable(), readTable()]);
  assert.ok(first.some((row) => row.pid === process.pid), 'the real process list came back');
  // Each read is its own copy, so the same array is the same read.
  for (const rows of others) assert.equal(rows, first);
  assert.notEqual(await readTable(), first, 'a question after the read has landed starts a new one');
});
