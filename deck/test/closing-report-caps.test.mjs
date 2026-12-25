/**
 * The closing report names every process cap a landing of its gate2 raised (landing-fixes spec 6, A8), a raise
 * pushed with main's merge before a refusal included, once each, and only from the deck's own landing lines.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { raiseLine } from '../../scripts/raise-caps.mjs';
import { closingReportOf } from '../closing-report.mjs';
import { KIND_GATE2 } from '../items.mjs';
import { addReply, beginLanding, listItems, postItem, settleLanding } from '../store.mjs';
import { tempDeck, withTicket } from '../testUtils.mjs';

const record = { feature: 'x', slug: 'x', slices: [] };
const MAIN = raiseLine({ name: 'SPAWN_CEILING', from: 15153, to: 15274, count: 15253 });
const FEATURE = raiseLine({ name: 'GIT_CEILING', from: 13500, to: 13530, count: 13512 });
const raisesIn = (gate) => closingReportOf(record, gate, []).body.split('\n').filter((line) => line.includes('cap raised'));

test('the closing report names each raise once, an earlier landing\'s included', (t) => {
  tempDeck(t);
  const repo = process.cwd();
  const { id } = postItem({ kind: KIND_GATE2, title: 'Gate 2', body: 'Walk it.', repo, ...withTicket({ pr: '#590', sha: '0305827' }, repo, 'yellow') });
  const gate = () => listItems().find((item) => item.id === id);
  const land = (outcome) => {
    beginLanding(id, { worktree: repo });
    settleLanding(id, outcome);
  };
  land({ ok: false, code: 1, line: `synced pilot 1a2b3c4 (main@7654321)\n${MAIN}\nNOT landed: feat/x merged red: 9 pass, 1 fail; pilot not pushed` });
  addReply(id, 'cap raised: SPAWN_CEILING 1 to 2, count 1');
  assert.deepEqual(raisesIn(gate()), [MAIN]);

  land({ ok: true, sha: '1a2b3c4', line: `landed feat/x on pilot at 1a2b3c4\nfull suite\n${FEATURE}\nmain gets pilot: #600` });
  assert.deepEqual(raisesIn(gate()), [MAIN, FEATURE]);
});

test('a landing that raised nothing adds no line, nor does one that only resembles a raise', () => {
  const said = (text) => ({ landing: { state: 'landed', sha: '1a2b3c4', line: text }, replies: [{ from: 'pilot', author: 'deck', event: 'landing-progress', text }] });
  assert.deepEqual(raisesIn(said('landed feat/x on pilot at 1a2b3c4')), []);
  assert.deepEqual(raisesIn(said('cap raised: SPAWN_CEILING 1 to 2, count 1 and more\nx cap raised: GIT_CEILING 1 to 2, count 1')), []);
  assert.deepEqual(raisesIn({ landing: { state: 'landed', sha: '1a2b3c4' } }), []);
});
