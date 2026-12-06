/**
 * smaller-start-prompt S8 (spec 10, L9): the run record keeps when Gate 1 was pressed, when the gate2 was
 * posted and how long each agent ran, so `pilot timings` can say how long a ticket's tail takes.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

import { KIND_GATE1, KIND_GATE2, KIND_TICKET, NOT_YET, SIGN_OFF } from '../items.mjs';
import { agentTimes, gateTimesOf, medianGate, stampGate } from '../run-times.mjs';
import { RunRefusal, nextRecord, recordFields } from '../runs.mjs';
import { listItems, postItem, recordsFor, registerRun, setSlices } from '../store.mjs';
import { deckOnAPort, shapedTicketBody, takeLive } from '../testUtils.mjs';

const REPO = path.join('D:', 'work', 'pilot');
const GATE1 = { artefact: 'docs/design/x/architecture.md', sha: '0305827', locked: 3, slices: '| S1 |', sliceCount: 3, branch: 'feat/x', surface: false };

test('a Sign off press stamps gate1At on the ticket\'s record, and a second press keeps the first', async (t) => {
  const base = await deckOnAPort(t);
  const ticket = takeLive(postItem({ kind: KIND_TICKET, sliceCount: 60, title: 'Apple', body: shapedTicketBody(), repo: REPO }).id);
  setSlices(registerRun({ repo: REPO, pid: 4242 }).id, [], undefined, { slug: 'x', ticket: ticket.id });
  const gate = postItem({ kind: KIND_GATE1, title: 'Gate 1', body: 'The design.\nBase: pilot', repo: REPO, ...GATE1, ticket: ticket.id });
  const press = (choice = SIGN_OFF) => fetch(`${base}/reply`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', origin: base },
    body: new URLSearchParams({ id: gate.id, choice }),
    redirect: 'manual',
  });
  const before = Date.now();
  assert.equal((await press()).status, 303);
  const first = recordsFor(REPO)[0].gate1At;
  assert.ok(Date.parse(first) >= before - 1000, `the deck's own clock stamped it, not the page: ${first}`);
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal((await press(NOT_YET)).status, 303);
  assert.equal((await press()).status, 303);
  assert.equal(listItems().find((item) => item.id === gate.id).replies.length, 3, 'the second Sign off was taken');
  assert.equal(recordsFor(REPO)[0].gate1At, first, 'the first press wins');
});

test('a Sign off pressed before the ticket has a record is on the record its first status writes (S15)', async (t) => {
  const base = await deckOnAPort(t);
  const ticket = takeLive(postItem({ kind: KIND_TICKET, sliceCount: 60, title: 'Apple', body: shapedTicketBody(), repo: REPO }).id);
  const run = registerRun({ repo: REPO, pid: 4242 });
  const gate = postItem({ kind: KIND_GATE1, title: 'Gate 1', body: 'The design.\nBase: pilot', repo: REPO, ...GATE1, ticket: ticket.id });
  const before = new Date().toISOString();
  const pressed = await fetch(`${base}/reply`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', origin: base },
    body: new URLSearchParams({ id: gate.id, choice: SIGN_OFF }),
    redirect: 'manual',
  });
  assert.equal(pressed.status, 303);
  const after = new Date().toISOString();
  assert.equal(recordsFor(REPO).length, 0, 'no record yet at the press');
  await new Promise((resolve) => setTimeout(resolve, 5));
  setSlices(run.id, [], undefined, { slug: 'x', ticket: ticket.id });
  const stamped = recordsFor(REPO)[0].gate1At;
  assert.ok(stamped >= before && stamped <= after, `the press's time, not the status call's: ${stamped} in [${before}, ${after}]`);
  setSlices(run.id, [], undefined, { slug: 'x', next: 'S2' });
  assert.equal(recordsFor(REPO)[0].gate1At, stamped, 'a later status keeps it');
});

test('gateTimesOf reads the first user Sign off on a ticket\'s gate1 and its first gate2 post, nothing else', () => {
  const items = [
    { kind: KIND_GATE1, ticket: 'itm_a', replies: [
      { from: 'user', text: NOT_YET, repliedAt: '2026-12-01T09:00:00.000Z' },
      { from: 'pilot', text: SIGN_OFF, repliedAt: '2026-12-01T09:30:00.000Z' },
      { from: 'user', text: SIGN_OFF, repliedAt: '2026-12-01T10:00:00.000Z' },
      { from: 'user', text: SIGN_OFF, repliedAt: '2026-12-01T11:00:00.000Z' },
    ] },
    { kind: KIND_GATE1, ticket: 'itm_b', replies: [{ from: 'user', text: SIGN_OFF, repliedAt: '2026-12-01T08:00:00.000Z' }] },
    { kind: KIND_GATE2, ticket: 'itm_a', postedAt: '2026-12-01T14:00:00.000Z' },
    { kind: KIND_GATE2, ticket: 'itm_a', postedAt: '2026-12-01T13:00:00.000Z' },
  ];
  assert.deepEqual(gateTimesOf(items, 'itm_a'), { gate1At: '2026-12-01T10:00:00.000Z', gate2At: '2026-12-01T13:00:00.000Z' });
  assert.deepEqual(gateTimesOf(items, 'itm_c'), { gate1At: undefined, gate2At: undefined }, 'another ticket\'s gates are not its own');
  assert.deepEqual(gateTimesOf(items, undefined), { gate1At: undefined, gate2At: undefined }, 'a record naming no ticket');
  const malformed = [
    { kind: KIND_GATE1, ticket: 'itm_d' },
    { kind: KIND_GATE1, ticket: 'itm_d', replies: [{ from: 'user', text: SIGN_OFF, repliedAt: 'soon' }] },
    { kind: KIND_GATE2, ticket: 'itm_d', postedAt: '2026-12-01' },
  ];
  assert.deepEqual(gateTimesOf(malformed, 'itm_d'), { gate1At: undefined, gate2At: undefined }, 'no replies, or a time that is not the deck\'s own stamp, is no gate time');
});

test('stampGate keeps the first stamp of each gate and refuses any other kind', () => {
  const once = stampGate({ slug: 'x' }, 'gate2', '2026-12-01T10:00:00.000Z');
  assert.equal(once.gate2At, '2026-12-01T10:00:00.000Z');
  assert.equal(stampGate(once, 'gate2', '2026-12-02T10:00:00.000Z').gate2At, '2026-12-01T10:00:00.000Z');
  assert.throws(() => stampGate({ slug: 'x' }, 'gate3', '2026-12-01T10:00:00.000Z'), /gate1 or gate2/);
});

test('agent rows merge by agent and slice, and an end alone is refused', () => {
  const started = agentTimes({ slug: 'x' }, [{ agent: 'implementer', slice: 'S2', start: '2026-12-01T10:00:00.000Z' }]);
  const ended = agentTimes(started, [{ agent: 'implementer', slice: 'S2', end: '2026-12-01T10:40:00.000Z' }]);
  assert.deepEqual(ended.agents, [{ agent: 'implementer', slice: 'S2', start: '2026-12-01T10:00:00.000Z', end: '2026-12-01T10:40:00.000Z' }]);
  const other = agentTimes(ended, [{ agent: 'implementer', slice: 'S3', start: '2026-12-01T11:00:00.000Z' }, { agent: 'qa', start: '2026-12-01T11:00:00.000Z' }]);
  assert.equal(other.agents.length, 3, 'another slice, or no slice, is another row');
  const again = agentTimes(ended, [{ agent: 'implementer', slice: 'S2', start: '2026-12-01T12:00:00.000Z' }]);
  assert.deepEqual(again.agents.map(({ start, end }) => [start, end]), [['2026-12-01T10:00:00.000Z', '2026-12-01T10:40:00.000Z'], ['2026-12-01T12:00:00.000Z', undefined]], 'a fix round starts a second row');
  const fixed = agentTimes(again, [{ agent: 'implementer', slice: 'S2', end: '2026-12-01T12:30:00.000Z' }]);
  assert.equal(fixed.agents[1].end, '2026-12-01T12:30:00.000Z', 'an end closes the newest row');
  assert.throws(() => agentTimes({ slug: 'x' }, [{ agent: 'qa', end: '2026-12-01T10:40:00.000Z' }]), /qa.*needs a start/);
  assert.throws(() => agentTimes(started, [{ agent: 'implementer', slice: 'S2', end: '2026-12-01T09:00:00.000Z' }]), /before its start/);
  assert.throws(() => agentTimes({ slug: 'x' }, [{ agent: 'qa', start: 'yesterday' }]), /agents\[0\]\.start/);
  assert.throws(() => agentTimes({ slug: 'x' }, [{ agent: '', start: '2026-12-01T10:00:00.000Z' }]), /agents\[0\]\.agent/);
  assert.throws(() => agentTimes({ slug: 'x' }, [{ agent: 'qa', slice: 'two', start: '2026-12-01T10:00:00.000Z' }]), /agents\[0\]\.slice/);
});

test('a status call carries agent rows into the record, refused as the run record refuses', () => {
  const first = nextRecord({ slug: 'x' }, recordFields({ slug: 'x', agents: [{ agent: 'implementer', slice: 'S2', start: '2026-12-01T10:00:00.000Z' }] }));
  const second = nextRecord(first, recordFields({ slug: 'x', agents: [{ agent: 'implementer', slice: 'S2', end: '2026-12-01T10:40:00.000Z' }] }));
  assert.deepEqual(second.agents, [{ agent: 'implementer', slice: 'S2', start: '2026-12-01T10:00:00.000Z', end: '2026-12-01T10:40:00.000Z' }]);
  assert.deepEqual(nextRecord(second, recordFields({ slug: 'x', next: 'S3' })).agents, second.agents, 'a call without rows keeps them');
  assert.throws(() => nextRecord({ slug: 'x' }, recordFields({ slug: 'x', agents: [{ agent: 'qa', end: '2026-12-01T10:40:00.000Z' }] })), RunRefusal);
  assert.throws(() => recordFields({ agents: [] }), /agents belongs to the run record/);
});

test('the median runs from the Gate 1 press to the gate2 post, over records with both', () => {
  const at = (minutes) => new Date(Date.UTC(2026, 11, 1, 10) + minutes * 60_000).toISOString();
  const records = [
    { slug: 'a', gate1At: at(0), gate2At: at(60) },
    { slug: 'b', gate1At: at(0), gate2At: at(120) },
    { slug: 'c', gate1At: at(0) },
  ];
  assert.equal(medianGate(records), 90 * 60_000);
  assert.equal(medianGate([...records, { slug: 'd', gate1At: at(0), gate2At: at(30) }]), 60 * 60_000, 'odd count: the middle one');
  assert.equal(medianGate([records[2]]), null, 'none complete');
  assert.equal(medianGate([...records, { slug: 'e', gate1At: at(60), gate2At: at(0) }, { slug: 'f', gate1At: 'soon', gate2At: at(0) }]), 90 * 60_000, 'a gate2 before its Gate 1, or a bad stamp, is no span');
});
