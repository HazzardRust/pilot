/**
 * idle-listen S5 (spec 5, 6, 7; L5, L6, L7): while the session has let go and is not busy, the mod asks the look's
 * `wake` every 30 s. A `clear` runs the ordinary hand-off (clear, `cleared`, the fixed prompt) and ends the poll;
 * `gone` ends it too; a typed turn ends the let-go with one `wake --typed`. A live session never polls. The host is
 * faked: `on` collects the hooks, `$` records each call, and `$.clock` is a hand-wound clock.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { register } from '../handoff-mod.mjs';
import { host as fakeHost, settled } from './lib/mod-host.mjs';

const ID = 'itm_0123456789ab';
const PROMPT = 'Pick up the hand-off on the deck.';

function hooksOf() {
  const hooks = {};
  register((event, handler) => { hooks[event] = event === 'turn.complete' ? settled(handler) : handler; });
  return hooks;
}

/** The shared fake host, and the repeating timers it holds. */
function host(outcomes) {
  const h = fakeHost(outcomes);
  return { ...h, everies: () => [...h.timers].filter((timer) => timer.every) };
}

const turnEnd = { answer: '', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' };
const next = async () => 'the rest';

/** A session that has let go: one turn end whose idle hand-off cleared and let go. */
async function lettingGo(outcomes) {
  const h = host({ turn: { act: 'clear', id: ID }, cleared: [{ act: 'letgo', id: ID }, { act: 'submit', id: ID, prompt: PROMPT }], ...outcomes });
  const hooks = hooksOf();
  await hooks['turn.complete'](h.$, turnEnd, next);
  return { ...h, hooks };
}

test('a wake runs the hand-off', async () => {
  const { calls, advance, looks, everies } = await lettingGo({ wake: [{ act: 'none', why: 'no reply' }, { act: 'clear', id: ID }] });

  assert.equal(everies().length, 1, 'one poll armed at the let-go');
  assert.equal(everies()[0].ms, 30_000, 'every 30 s');
  await advance(30_000);
  assert.equal(calls.filter(({ call }) => call === 'command.run').length, 1, 'the first poll, no reply, clears nothing');
  await advance(30_000);

  assert.deepEqual(looks('wake').map(({ argv }) => argv.slice(2)), [['wake', '--id', ID], ['wake', '--id', ID]]);
  const after = calls.slice(calls.indexOf(looks('wake')[1]) + 1).map(({ call, argv, input }) => (call === 'process.run' ? argv[2] : input?.command ?? input?.text));
  assert.deepEqual(after, ['clear', 'cleared', PROMPT], 'clear, cleared, one submit of the prompt');
  assert.equal(everies().length, 0, 'the poll is cancelled');
  await advance(120_000);
  assert.equal(looks('wake').length, 2, 'no poll after the wake');
  assert.equal(calls.filter(({ call }) => call === 'prompt.submit').length, 1);
});

test('a closed hand-off ends the poll', async () => {
  const { advance, looks, everies, calls } = await lettingGo({ wake: { act: 'gone', why: 'closed' } });

  await advance(120_000);
  assert.equal(looks('wake').length, 1, 'one look, then no more');
  assert.equal(everies().length, 0);
  assert.equal(calls.filter(({ call }) => call === 'command.run').length, 1, 'only the let-go clear');
});

test('a live context starts none', async () => {
  // A hand-off that submits: the session stays live, and nothing polls for a wake.
  const h = host({ turn: { act: 'clear', id: ID }, cleared: { act: 'submit', id: ID, prompt: PROMPT }, wake: { act: 'clear', id: ID } });
  const hooks = hooksOf();
  await hooks['turn.complete'](h.$, turnEnd, next);
  await hooks['turn.complete'](h.$, turnEnd, next);
  await h.advance(600_000);

  assert.equal(h.looks('wake').length, 0, 'no wake look without a let-go');
  assert.equal(h.everies().length, 0, 'no poll armed');
});

test('a typed turn ends the let-go', async () => {
  const { $, hooks, advance, looks, timers } = await lettingGo({ wake: { act: 'gone', why: 'typed' } });

  assert.equal(await hooks['turn.start']($, { text: 'hi', turnId: 't2' }, next), 'the rest', "the turn's own result stands");
  assert.equal(timers.size, 0, 'no timer left');
  assert.deepEqual(looks('wake').map(({ argv }) => argv.slice(2)), [['wake', '--id', ID, '--typed']], 'one wake --typed look');
  await advance(120_000);
  assert.equal(looks('wake').length, 1, 'and no poll after it');
});

test("a subagent's turn does not end the let-go", async () => {
  const { $, hooks, looks, everies } = await lettingGo({ wake: { act: 'none', why: 'no reply' } });

  await hooks['turn.start']($, { text: '', turnId: 't3', agentId: 'a1' }, next);
  assert.equal(looks('wake').length, 0);
  assert.equal(everies().length, 1, 'still polling');
});

test('a prompt typed while an idle hand-off clears ends the let-go before it is polled', async () => {
  const h = host({ turn: { act: 'clear', id: ID }, cleared: { act: 'letgo', id: ID }, wake: { act: 'gone', why: 'typed' } });
  const hooks = hooksOf();
  const { run } = h.$.process;
  h.$.process.run = async (argv) => {
    if (argv[2] === 'cleared') await hooks['turn.start'](h.$, { text: '', turnId: 't2' }, next);
    return run(argv);
  };
  await hooks['turn.complete'](h.$, turnEnd, next);

  assert.deepEqual(h.looks('wake').map(({ argv }) => argv.at(-1)), ['--typed']);
  assert.deepEqual(h.everies(), []);
});
