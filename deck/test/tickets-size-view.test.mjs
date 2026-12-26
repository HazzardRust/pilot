/**
 * edge-cases-in-plans S6 (spec 10, E12, E15): a ticket's size comes from its signed plan only. Before Gate 1 the row
 * reads "sized at Gate 1", whatever count an old store kept on the ticket.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registered } from '../testUtils.mjs';

const { ticketsView } = await import('../view/tickets.mjs');

const MINE = 'C:/work/pilot';
const AT = '2026-11-20T10:00:00.000Z';

const aTicket = (id, state, over = {}) => ({
  id, kind: 'ticket', title: `ticket ${id}`, body: 'spec', repo: MINE, state, postedAt: AT, replies: [], ...over,
});

const reads = (items) => ({
  seq: 1, items, runs: [registered({ repo: MINE, startedAt: AT, pid: process.pid })], numbers: {}, agents: {}, added: [],
  lanes: { coPilots: {}, switches: {}, records: [] }, held: [], alerts: {},
});

const rowOf = (items, id) =>
  ticketsView(reads(items), { run: MINE }).groups.flatMap(({ rows }) => rows).find((row) => row.id === id);

test('an unsigned ticket reads sized at Gate 1', () => {
  const row = rowOf([aTicket('itm_0000000000r1', 'red', { sliceCount: 6 })], 'itm_0000000000r1');
  assert.equal(row.parts, null);
  assert.equal(row.size, 'sized at Gate 1');
});

test('a signed plan shows its count', () => {
  const plan = { sliceCount: 1, artefact: 'docs/design/x/architecture.md', gate1: 'itm_0000000000a1' };
  const row = rowOf([aTicket('itm_0000000000r2', 'red', { plan, sliceCount: 6 })], 'itm_0000000000r2');
  assert.equal(row.parts, '1 slice');
  assert.equal(row.size, null);
});

test('a plan signed with layers names its layers', () => {
  const plan = { sliceCount: 3, size: 1200, layers: 2, artefact: 'docs/design/x/architecture.md', gate1: 'itm_0000000000a1' };
  assert.equal(rowOf([aTicket('itm_0000000000r3', 'red', { plan })], 'itm_0000000000r3').parts, '2 layers, 1 slice');
});
