/** S6 of deck-message-events (spec 7; A9): `pilot deck --pause on|off`, the pilot's way to the pause S5 stores. */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { pauseOf } from '../deck-pause.mjs';
import { readDeck } from '../store-core.mjs';
import { deckOnAPort, freePort, tempDeck } from '../testUtils.mjs';

const CLI = fileURLToPath(new URL('../../bin/pilot.mjs', import.meta.url));
const NOT_SET = { code: 1, stdout: '', stderr: 'the deck is not answering; the pause is not set\n' };

/** The command as the pilot runs it, against the deck on `port`. Not the sync form: that deck answers from this process. */
const pause = (port, ...words) =>
  new Promise((resolve) => {
    const env = { ...process.env, PILOT_DECK_PORT: String(port), PILOT_RUNE_NO_FETCH: '1' };
    execFile(process.execPath, [CLI, 'deck', '--pause', ...words], { env, timeout: 20_000 }, (err, stdout, stderr) =>
      resolve({ code: err ? err.code : 0, stdout, stderr }));
  });

/** The port of a deck that wants its store's own secret, as the real one does; `secret` makes it want another. */
const guardedDeck = async (t, secret) => new URL(await deckOnAPort(t, { secret })).port;

test("the pilot's command pauses", async (t) => {
  const port = await guardedDeck(t);

  assert.deepEqual(await pause(port, 'on'), { code: 0, stdout: 'deck paused\n', stderr: '' });
  assert.equal(pauseOf(readDeck())?.by, 'pilot');

  assert.deepEqual(await pause(port, 'off'), { code: 0, stdout: 'deck resumed\n', stderr: '' });
  assert.equal(pauseOf(readDeck()), null);
});

test('anything but on or off is the usage error', async (t) => {
  const port = await guardedDeck(t);
  for (const words of [['maybe'], [], ['on', 'off']]) {
    assert.deepEqual(await pause(port, ...words), { code: 2, stdout: '', stderr: 'usage: pilot deck --pause on|off\n' }, words.join(' '));
  }
  assert.equal(pauseOf(readDeck()), null);
});

test('no deck, or one that refuses, is said', async (t) => {
  tempDeck(t);
  assert.deepEqual(await pause(await freePort(), 'on'), NOT_SET, 'a closed port');

  assert.deepEqual(await pause(await guardedDeck(t, 'another-secret'), 'on'), NOT_SET, 'a deck that wants another secret');
  assert.equal(pauseOf(readDeck()), null);
});
