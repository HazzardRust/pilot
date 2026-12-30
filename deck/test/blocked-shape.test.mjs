/**
 * S5 of yellow-lane (spec 7, A1): a `Blocked:` question or walkthrough naming a ticket is posted
 * `blocking`, or the deck refuses it with the rule, so a gate2 cannot pass over a blocked step.
 * Every test takes its own store; nothing touches 4321.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

import { aTicket, takeLive, tempDeck } from '../testUtils.mjs';
import { blockedShapeGaps } from '../blocked-shape.mjs';

const { DeckRefusal, listItems } = await import('../store.mjs');
const { callTool } = await import('../server.mjs');
const { itemFor } = createRequire(import.meta.url)('../../hooks/lib/blocked.js');

const RULE = 'a blocked step is a blocking item: post it with blocking: true';
const SKIP_ONLY = 'a blocked step recommends Skip it, the only default the deck takes for it';
const TITLE = 'Blocked: git push origin main';

/** The hook's own item (`itemFor`) for a denied Bash call. */
const hookItem = (repo, extra = {}, ticket = null, hint = null) =>
  itemFor({ repo, command: 'git push origin main', shell: 'bash', reason: 'denied', agent: 'pilot:pilot-qa', source: 'denied', ...extra }, ticket, hint);

/** The hook's question on `ticket`, unflagged unless `extra` flags it. */
const aBlockedQuestion = (ticket, extra = {}) => ({ ...hookItem(ticket.repo), ticket: ticket.id, ...extra });

test('an unflagged blocked step is refused', (t) => {
  for (const kind of ['question', 'walkthrough']) {
    assert.deepEqual(blockedShapeGaps({ kind, title: TITLE, ticket: 'itm_a', blocking: undefined }), [RULE], kind);
    assert.deepEqual(blockedShapeGaps({ kind, title: TITLE, ticket: 'itm_a', blocking: false }), [RULE], `${kind}, blocking false`);
  }

  tempDeck(t);
  const ticket = takeLive(aTicket('Ship it', 'yellow').id);
  const before = listItems().length;
  assert.throws(
    () => callTool('deck_post', aBlockedQuestion(ticket)),
    (error) => error instanceof DeckRefusal && error.message.includes(RULE),
    'deck_post refuses with the rule',
  );
  assert.equal(listItems().length, before, 'nothing is stored, and nothing is upgraded to blocking silently');
  // The title is the denied command, and the refusal runs before the credential check: it echoes neither.
  const secret = 'Blocked: curl -H "Authorization: Bearer ghp_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"';
  assert.throws(
    () => callTool('deck_post', aBlockedQuestion(ticket, { title: secret })),
    (error) => error instanceof DeckRefusal && error.message.includes(RULE) && !error.message.includes('ghp_'),
    'the refusal does not echo the title',
  );
});

test("#620's item passes", (t) => {
  assert.deepEqual(blockedShapeGaps({ kind: 'question', title: TITLE, ticket: 'itm_a', blocking: true }), []);

  tempDeck(t);
  const ticket = takeLive(aTicket('Ship it', 'yellow').id);
  callTool('deck_post', aBlockedQuestion(ticket, { blocking: true }));
  assert.equal(listItems().find((item) => item.title === TITLE)?.blocking, true, 'posted blocking, as blocked.js sends it');
});

test('a blocked step recommends only Skip it', (t) => {
  const fields = { kind: 'question', title: TITLE, ticket: 'itm_a', blocking: true };
  assert.deepEqual(blockedShapeGaps({ ...fields, recommended: 'I ran it' }), [SKIP_ONLY]);
  assert.deepEqual(blockedShapeGaps({ ...fields, recommended: 'Skip it' }), [], "the hook's own shape");

  tempDeck(t);
  const ticket = takeLive(aTicket('Ship it', 'yellow').id);
  assert.throws(
    () => callTool('deck_post', aBlockedQuestion(ticket, { blocking: true, recommended: 'I ran it' })),
    (error) => error instanceof DeckRefusal && error.message.includes(SKIP_ONLY),
    'deck_post refuses it',
  );
});

test('an unticketed one passes', () => {
  for (const kind of ['question', 'walkthrough']) {
    assert.deepEqual(blockedShapeGaps({ kind, title: TITLE, ticket: undefined, blocking: undefined }), [], kind);
  }
  assert.deepEqual(blockedShapeGaps({ kind: 'question', title: 'Which schema?', ticket: 'itm_a' }), [], 'not a blocked step');
  assert.deepEqual(blockedShapeGaps({ kind: 'note', title: TITLE, ticket: 'itm_a' }), [], 'another kind holds no gate');
});

// standard-steps S2, spec 8: a command arrives fenced and whole, so a hand-written one left on its line is refused.
test('an unfenced command is refused', (t) => {
  const gapsOf = (body, ticket) => blockedShapeGaps({ kind: 'question', title: TITLE, ticket, blocking: ticket && true, body });
  for (const ticket of ['itm_a', undefined]) {
    const [gap, ...rest] = gapsOf('It was denied.\n\nCommand: npm test', ticket);
    assert.match(gap, /^line 3 is a command outside a fenced block/);
    assert.deepEqual(rest, []);
    for (const tool of ['Agent', 'mcp__github__merge_pull_request']) assert.deepEqual(gapsOf(`It was denied.\n\nCommand: ${tool}`, ticket), [], tool);
    assert.deepEqual(gapsOf('It was denied.\n\n```bash\necho "\nCommand: npm test"\n```', ticket), [], 'inside the fence it is the command');
  }
  // The line the hook wrote before this shape, from a session still on that plugin.
  assert.deepEqual(gapsOf('Denied.\n\nCommand: npm test\n\nReason: x\n\nAgent: pilot:pilot-qa\n\nRun it yourself and press I ran it.', 'itm_a'), []);

  tempDeck(t);
  assert.throws(
    () => callTool('deck_post', { kind: 'question', title: TITLE, body: 'Command: git push origin main', repo: 'D:/work/alpha', author: '' }),
    (error) => error instanceof DeckRefusal && error.message.includes('line 1 is a command'),
  );
});

test("the hook's longest item is stored whole, and only the command is uncounted", (t) => {
  tempDeck(t);
  const repo = 'D:/work/alpha';
  const wordy = { description: 'd'.repeat(5000), reason: 'r'.repeat(5000), cwd: `D:/${'c'.repeat(5000)}` };
  for (const length of [1300, 63_000]) {
    const command = `echo ${'x\n'.repeat(length / 2)}`;
    const item = hookItem(repo, { command, ...wordy }, null, 'h'.repeat(260));
    callTool('deck_post', item);
    const stored = listItems().find(({ body }) => body === item.body);
    assert.ok(stored.body.includes(`\n\`\`\`bash\n${command}\n\`\`\`\n`), `${length} characters`);
  }
  callTool('deck_post', { ...hookItem(repo, { command: `echo ${'x'.repeat(70_000)}` }) });
  assert.ok(listItems().some(({ body }) => body.includes('70005 characters long')), 'one past the limit still reaches the user');
  assert.throws(
    () => callTool('deck_post', { ...hookItem(repo), body: `${hookItem(repo).body}${'x'.repeat(1200)}` }),
    (error) => error instanceof DeckRefusal && error.message.includes('1200'),
  );
});
