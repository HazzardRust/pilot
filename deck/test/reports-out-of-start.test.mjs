/**
 * reports-out-of-start S1: the deck keeps reports and ticket bodies out of a start (spec 1, 2, 4, 5; L2-L6).
 * A `Findings:` reply closes its report in the same write; an open read keeps the newest 3 reports; the
 * pilot's open read stays at 20; a windowed ticket read clips its body.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { findingsOn } from '../closing-report.mjs';
import { KIND_REPORT, isOpen } from '../items.mjs';
import { BODY_CLIP, REPORT_CAP, selectItems, windowOf } from '../read.mjs';
import { callTool, readLimit } from '../server-tools.mjs';
import { addPilotMessage, listItems } from '../store.mjs';
import { postStored, tempDeck } from '../testUtils.mjs';

const REPO = path.resolve('D:/work/alpha');
const stored = (id) => listItems().find((item) => item.id === id);
const at = (n) => new Date(Date.UTC(2026, 11, 6, 0, n)).toISOString();

test('a Findings reply closes its report', (t) => {
  tempDeck(t);
  const report = postStored({ kind: KIND_REPORT, title: 'Closing report', body: 'What landed.', repo: REPO });
  addPilotMessage(report.id, 'Findings: the suite took 5 min.');
  const after = stored(report.id);
  assert.equal(isOpen(after), false, 'closed in the same write as the reply');
  assert.ok(after.resolvedAt);
  assert.ok(after.body.endsWith('Findings: the suite took 5 min.'));
  assert.equal(after.notice, undefined, 'a report closes silently');
});

test('findingsOn closes only a report, only on a pilot Findings reply', () => {
  const report = () => ({ kind: KIND_REPORT, body: 'What landed.', replies: [] });
  const closed = report();
  assert.equal(findingsOn(closed, 'Findings: ok', 'pilot', at(1)), true);
  assert.equal(closed.resolvedAt, at(1));
  const notFindings = report();
  assert.equal(findingsOn(notFindings, 'Kept: x', 'pilot', at(1)), false);
  assert.equal(notFindings.resolvedAt, undefined);
  assert.equal(notFindings.body, 'What landed.');
  const byUser = report();
  assert.equal(findingsOn(byUser, 'Findings: ok', 'user', at(1)), false);
  assert.equal(byUser.body, 'What landed.');
  const question = { kind: 'question', body: 'A or B?', replies: [] };
  assert.equal(findingsOn(question, 'Findings: ok', 'pilot', at(1)), false);
  assert.equal(question.body, 'A or B?');
});

test('an open read keeps the newest 3 reports', () => {
  const reports = Array.from({ length: 10 }, (_, n) => ({ id: `r${n}`, kind: KIND_REPORT, title: `R${n}`, body: 'b', postedAt: at(n), replies: [] }));
  const questions = [0, 1].map((n) => ({ id: `q${n}`, kind: 'question', title: `Q${n}`, body: 'b', postedAt: at(20 + n), replies: [] }));
  const items = [...reports.slice(0, 5), questions[0], ...reports.slice(5), questions[1]];
  assert.equal(REPORT_CAP, 3);
  const open = selectItems(items, { open: true, brief: true });
  assert.deepEqual(open.map((item) => item.id), ['q0', 'r7', 'r8', 'r9', 'q1']);
  assert.equal(selectItems(items, { open: false }).length, 12, 'a read of every item keeps every report');
});

test('the pilot cannot widen its open read', (t) => {
  assert.deepEqual(readLimit({ limit: 100 }, 'pilot', true), { limit: 20, capped: { asked: 100, limit: 20 } });
  assert.deepEqual(readLimit({ limit: 10 }, 'pilot', true), { limit: 10 });
  assert.deepEqual(readLimit({ limit: 100 }, 'qa', true), { limit: 100 });
  assert.deepEqual(readLimit({ limit: 100 }, 'pilot', false), { limit: 100 });
  assert.deepEqual(readLimit({}, 'pilot', true), { limit: 20 });
  assert.throws(() => readLimit({ limit: 101 }, 'qa', true), /limit must be a whole number/);

  tempDeck(t);
  for (let n = 0; n < 25; n += 1) postStored({ kind: 'question', title: `Q${n}`, body: 'b', repo: REPO });
  const one = listItems()[0].id;
  assert.equal(JSON.parse(callTool('deck_read', { id: one, open: true, limit: 100, repo: REPO }).content[0].text).capped, undefined, 'a read by id is never capped');
  for (const brief of [false, true]) {
    const answer = JSON.parse(callTool('deck_read', { open: true, limit: 100, repo: REPO, brief }).content[0].text);
    assert.equal(answer.items.length, 20, `brief ${brief}`);
    assert.deepEqual(answer.capped, { asked: 100, limit: 20 }, `brief ${brief}`);
  }
  const qa = JSON.parse(callTool('deck_read', { open: true, limit: 100, repo: REPO, author: 'pilot:pilot-qa' }).content[0].text);
  assert.equal(qa.items.length, 25);
  assert.equal(qa.capped, undefined);
});

test('a windowed ticket read clips its body', () => {
  const long = 'x'.repeat(13800);
  const replies = Array.from({ length: 2 }, (_, n) => ({ from: 'pilot', text: `m${n}`, repliedAt: at(n) }));
  const ticket = { id: 't1', kind: 'ticket', title: 'T', body: long, replies };
  const shown = windowOf(ticket, 3);
  assert.ok(JSON.stringify(shown).length <= 3000, `${JSON.stringify(shown).length} chars`);
  assert.equal(shown.body.length, BODY_CLIP);
  assert.equal(shown.bodyClipped, 13800);
  assert.deepEqual(shown.replies, replies, 'the replies stay');
  assert.equal(ticket.body, long, 'the stored item is not cut');
  for (const messages of ['all', -1]) {
    const whole = windowOf(ticket, messages);
    assert.equal(whole.body, long, `messages ${messages}`);
    assert.equal(whole.bodyClipped, undefined);
  }
  assert.equal(windowOf({ ...ticket, kind: 'gate1' }, 3).body, long, 'a gate1 body stays whole');
  assert.equal(windowOf({ ...ticket, body: 'short' }, 3).bodyClipped, undefined);
});

test('the deck files stay under their cap', () => {
  const deck = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  // facades.test.mjs holds the bar for every deck file; this names the ones the slice grew or folded.
  const lines = (file) => fs.readFileSync(path.join(deck, file), 'utf8').split('\n').length;
  for (const file of ['store-items.mjs', 'closing-report.mjs', 'read.mjs', 'server-tools.mjs']) assert.ok(lines(file) <= 800, `${file} has ${lines(file)} lines`);
});
