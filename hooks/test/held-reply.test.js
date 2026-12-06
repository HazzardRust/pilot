'use strict';

/**
 * The next session is handed the reply (resume-handed-needs spec 1, L2, L4): on a real daemon on a test port,
 * a user's answer to a pilot question is handed to a pilot session by its `deck_read`, that session ends without
 * answering, and the next session's start names the thread, says `held`, and quotes the reply whole, byte-equal
 * inside its JSON quote.
 */

const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const path = require('node:path');

const lane = require('../session-handoff.js');

const REPO = path.join(os.tmpdir(), 'pilot-held-reply-repo');

test('the next session is handed the reply', async function (t) {
  const { deckOnAPort } = await import('../../deck/testUtils.mjs');
  const store = await import('../../deck/store.mjs');
  const { callTool } = await import('../../deck/server.mjs');
  const base = await deckOnAPort(t);
  const before = process.env.PILOT_DECK_PORT;
  t.after(function () { if (before === undefined) delete process.env.PILOT_DECK_PORT; else process.env.PILOT_DECK_PORT = before; });
  process.env.PILOT_DECK_PORT = new URL(base).port;

  const question = store.postItem({ kind: 'question', title: 'Which port?', body: 'A or B', repo: REPO });
  // 900 characters of the user's own, with the shapes a one-liner would have flattened.
  const reply = 'B, and keep the old one.\n\n  ' + 'p'.repeat(858) + '\t"quoted"\\ end';
  assert.strictEqual(reply.length, 900);
  store.addReply(question.id, reply);
  callTool('deck_read', { repo: REPO }); // the pilot session that took it and ended unanswered
  assert.ok(store.listItems().find(function (i) { return i.id === question.id; }).replies[0].deliveredAt, 'handed over');

  const result = await lane.run({ session_id: 'next', cwd: REPO, hook_event_name: 'SessionStart', source: 'clear' });

  const context = result.payload.hookSpecificOutput.additionalContext;
  assert.ok(context.includes(question.id + ' held: ' + JSON.stringify(reply) + '\n'), 'the id, held, and the reply whole in its quote');
  const owed = context.slice(context.indexOf('--- begin owed ---'), context.indexOf('--- end owed ---'));
  assert.strictEqual(owed.split('\n').length, 3, 'one row between the markers: the reply\'s newlines stay escaped');
});
