/**
 * S4 of yellow-lane (spec 6, L4): a ticket-making proposal is a `question` with `proposal: true`
 * and no `ticket`. It never holds a gate1, signoff or gate2, and the Tickets tab still lists it open.
 * The deck checks the flag itself: only a boolean `true`, only on a question, never beside
 * `ticket` or `blocking`.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { KIND_GATE1, KIND_GATE2, KIND_QUESTION, KIND_SIGNOFF, KIND_TICKET, KIND_WALKTHROUGH, SIGN_OFF, holdsGates } from '../items.mjs';
import { proposalShapeGaps } from '../question-shape.mjs';
import { DeckRefusal, addReply, listItems, postItem } from '../store.mjs';
import { callTool } from '../server.mjs';
import { postStored, shapedTicketBody, takeLive, tempDeck } from '../testUtils.mjs';

const REPO = path.resolve('D:/work/pilot');
const GATE1 = { artefact: 'docs/design/x/architecture.md', sha: '31efcb0', locked: 3, slices: '| S1 | x | 1 |', sliceCount: 1, surface: false, branch: 'feat/x' };

const propose = (extra = {}) =>
  callTool('deck_post', { kind: KIND_QUESTION, title: 'Make these tickets?', body: 'Make these three tickets, one per surface?', repo: REPO, proposal: true, ...extra });
const reread = (id) => listItems().find((item) => item.id === id);
const proposals = () => listItems().filter((item) => item.proposal === true);
const refusedNaming = (...words) => (error) => error instanceof DeckRefusal && words.every((word) => error.message.includes(word));

test('a proposal is posted without a ticket', (t) => {
  tempDeck(t);
  const ticket = postStored({ kind: KIND_TICKET, title: 'Built', body: shapedTicketBody('Built'), repo: REPO, sliceCount: 3, state: 'green' });

  assert.match(propose().content[0].text, /^Posted itm_[0-9a-f]+/);
  assert.equal(proposals().length, 1, 'stored with its flag');

  assert.throws(() => propose({ ticket: ticket.id }), refusedNaming('proposal', 'ticket'), 'with ticket');
  assert.throws(() => propose({ blocking: true, recommended: 'A', options: ['A', 'B'] }), refusedNaming('proposal', 'blocking'), 'with blocking');
  for (const value of ['true', 1, null]) {
    assert.throws(() => propose({ proposal: value }), refusedNaming('proposal', 'true'), `proposal ${JSON.stringify(value)}`);
  }
  assert.throws(
    () => callTool('deck_post', { kind: KIND_WALKTHROUGH, title: 'Walk it', body: 'Steps.', repo: REPO, proposal: true }),
    refusedNaming('takes no proposal'),
    'on another kind',
  );
  assert.equal(proposals().length, 1, 'nothing refused was stored');

  // proposal: false is the default spelled out: a plain question, which may name its ticket.
  const plain = propose({ proposal: false, ticket: ticket.id }).content[0].text.match(/itm_[0-9a-f]+/)[0];
  assert.equal(reread(plain).proposal, undefined, 'stored without the flag');
  assert.equal(holdsGates(reread(plain)), true, 'it holds gates like any open question');
});

test('a proposal holds no gate1, signoff or gate2', (t) => {
  tempDeck(t);
  const red = postItem({ kind: KIND_TICKET, title: 'Planned', body: shapedTicketBody('Planned'), repo: REPO });
  const yellow = postStored({ kind: KIND_TICKET, title: 'Built', body: shapedTicketBody('Built'), repo: REPO, sliceCount: 3, state: 'yellow' });
  const id = propose().content[0].text.match(/itm_[0-9a-f]+/)[0];
  const proposal = reread(id);

  takeLive(red.id);
  assert.equal(postItem({ kind: KIND_GATE1, title: 'Gate 1', body: 'The artefact.\nBase: pilot\nExpected size: 100 changed lines in 1 layer', repo: REPO, ticket: red.id, ...GATE1 }).kind, KIND_GATE1);
  assert.equal(postItem({ kind: KIND_SIGNOFF, title: 'Ship it?', body: 'Ready?', repo: REPO }).kind, KIND_SIGNOFF);
  takeLive(yellow.id);
  assert.equal(postItem({ kind: KIND_GATE2, title: 'Gate 2', body: 'Walk it.', repo: REPO, pr: '#250', sha: '0305827', ticket: yellow.id }).kind, KIND_GATE2);
  assert.equal(reread(id).resolvedAt, undefined, 'the proposal is still open');

  assert.equal(holdsGates(proposal), false, 'a proposal');
  const plain = postItem({ kind: KIND_QUESTION, title: 'Which?', body: 'which?', repo: REPO });
  assert.equal(holdsGates(reread(plain.id)), true, 'an unticketed plain question still does');
  const held = (error) => refusedNaming(plain.id)(error) && !error.message.includes(id);
  const signoff = postItem({ kind: KIND_SIGNOFF, title: 'Ship it?', body: 'Ready?', repo: REPO });
  assert.throws(() => addReply(signoff.id, SIGN_OFF), held, "and holds a signoff's press, naming it alone");
});

test('the Tickets tab still lists it', (t) => {
  tempDeck(t);
  const id = propose().content[0].text.match(/itm_[0-9a-f]+/)[0];
  const read = JSON.parse(callTool('deck_read', { repo: REPO, open: true }).content[0].text);
  const listed = read.items.find((item) => item.id === id);
  assert.ok(listed, 'an open read lists it');
  assert.equal(listed.proposal, true);
  assert.equal(listed.ticket, undefined);
});

// itm_a2f84d1cca4f's first two lines, copied from the deck store: the case that led with context and a table.
const CASE = [
  'Autonomy remedies, ticket itm_916cf5c53fc9. Threads: itm_c7105a46dd02 (mine), itm_a1c623ca3c88 (problem). Min = per 12-day window. Detail cols in first reply.',
  '|#|Ticket|Kind|Rooted in|Effect on count|Estimate|Position|',
  '|-|-|-|-|-|-|-|',
].join('\n');
const TABLE_FIRST = CASE.split('\n').slice(1).join('\n');
const SKILL = fileURLToPath(new URL('../../skills/ticket-making/SKILL.md', import.meta.url));
/** ticket-making's worked example: the first fenced block under `## The proposal`. */
const workedExample = () => {
  const section = readFileSync(SKILL, 'utf8').replace(/\r\n/g, '\n').split(/^## The proposal$/m)[1].split(/^## /m)[0];
  return section.match(/^```text\n([\s\S]*?)\n```$/m)[1];
};

test('a table-first proposal is refused', (t) => {
  tempDeck(t);
  assert.equal(proposalShapeGaps(CASE, { proposal: true }).length, 1, "the case's line 1 asks nothing");
  assert.equal(proposalShapeGaps('\n  | # | Queue these? |\n|---|---|', { proposal: true }).length, 1, 'a body opening with a table row');
  for (const body of [CASE, TABLE_FIRST]) {
    assert.throws(() => propose({ body }), refusedNaming('a proposal opens with its question', 'question line'), body.slice(0, 20));
  }
  assert.equal(proposals().length, 0, 'nothing refused was stored');
});

test('a question-first proposal is stored', (t) => {
  tempDeck(t);
  const example = workedExample();
  assert.deepEqual(proposalShapeGaps(example, { proposal: true }), []);
  const id = propose({ body: example }).content[0].text.match(/itm_[0-9a-f]+/)[0];
  assert.equal(reread(id).body, example);
  // Not a proposal: the shape is not asked of it.
  assert.deepEqual(proposalShapeGaps(TABLE_FIRST, {}), []);
  assert.equal(postItem({ kind: KIND_QUESTION, title: 'Which?', body: TABLE_FIRST, repo: REPO }).kind, KIND_QUESTION);
});
