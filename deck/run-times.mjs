/**
 * The run record's times (smaller-start-prompt spec 10, L9): when Gate 1 was pressed, when the gate2 was
 * posted, and when each agent started and ended. Pure: the gates' times come off the deck's own items, never a
 * time a client sent, and `nextRecord` merges a status call's agent rows here.
 */

import { isOneLine } from './items-bounds.mjs';
import { KIND_GATE1, KIND_GATE2, SIGN_OFF, chosenOf } from './items.mjs';

/** A bad agent row; `nextRecord` answers it as the run record's own refusal. */
export class TimesRefusal extends Error {
  constructor(message) {
    super(message);
    this.name = 'TimesRefusal';
  }
}

/** The most agent rows a record keeps: the newest, as friction keeps its newest. */
const MAX_AGENT_ROWS = 100;
const MAX_AGENT_CHARS = 60;
const SLICE = /^S[1-9]\d{0,2}$/;

const isInstant = (value) => typeof value === 'string' && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString() === value;

/**
 * The gate times the deck's own items hold for `ticketId` (S15): the first user Sign off on its gate1 and its first
 * gate2 post, both stamped by the deck. A record takes them on its next status write; a record already carrying one keeps it. Each is undefined while there is none.
 */
export function gateTimesOf(items, ticketId) {
  const mine = (kind) => (typeof ticketId === 'string' && Array.isArray(items) ? items : []).filter((item) => item?.kind === kind && item.ticket === ticketId);
  const signOff = (reply) => reply?.from === 'user' && chosenOf({ options: [SIGN_OFF], replies: [reply] }) === SIGN_OFF;
  const first = (times) => times.filter(isInstant).sort()[0];
  return {
    gate1At: first(mine(KIND_GATE1).flatMap((gate) => (Array.isArray(gate.replies) ? gate.replies : []).filter(signOff).map((reply) => reply.repliedAt))),
    gate2At: first(mine(KIND_GATE2).map((gate) => gate.postedAt)),
  };
}

/** One row as sent, checked cell by cell; a row is a start, an end, or both. */
function agentRow(row, index) {
  const where = `agents[${index}]`;
  if (row === null || typeof row !== 'object' || Array.isArray(row)) throw new TimesRefusal(`${where} must be {agent, slice?, start?, end?}`);
  const { agent, slice, start, end } = row;
  if (typeof agent !== 'string' || agent.trim() === '' || agent.length > MAX_AGENT_CHARS || !isOneLine(agent)) {
    throw new TimesRefusal(`${where}.agent must be one line of 1 to ${MAX_AGENT_CHARS} characters`);
  }
  if (slice !== undefined && (typeof slice !== 'string' || !SLICE.test(slice))) throw new TimesRefusal(`${where}.slice must be S<n>, not ${JSON.stringify(slice)}`);
  for (const [name, value] of [['start', start], ['end', end]]) {
    if (value !== undefined && !isInstant(value)) throw new TimesRefusal(`${where}.${name} must be an ISO time such as 2026-12-01T10:00:00.000Z`);
  }
  if (start === undefined && end === undefined) throw new TimesRefusal(`${where} carries neither start nor end`);
  return { agent: agent.trim(), ...(slice === undefined ? {} : { slice }), ...(start === undefined ? {} : { start }), ...(end === undefined ? {} : { end }) };
}

/** A status call's agent rows, each checked on its own; whether an end has its start is `agentTimes`'s. */
export function agentRows(rows) {
  if (!Array.isArray(rows)) throw new TimesRefusal('agents must be a list of {agent, slice?, start?, end?}');
  return rows.map(agentRow);
}

const sameAgent = (a, b) => a.agent === b.agent && a.slice === b.slice;

/** An agent's plain name: a hook sends `pilot:pilot-implementer` where a person types `implementer`. */
const bare = (agent) => agent.replace(/^pilot:/, '').replace(/^pilot-/, '');

/** How far a typed time may be from what the tools saw and still mean the same run. */
const TYPED_SLACK_MS = 2 * 60_000;

/** Whether a typed `row` and a tool's row `kept` are one run of one agent; a part only one of them names is no difference. */
function sameRun(kept, row) {
  if (kept.id === undefined || bare(kept.agent) !== bare(row.agent)) return false;
  if (kept.slice !== undefined && row.slice !== undefined && kept.slice !== row.slice) return false;
  const from = Date.parse(kept.start);
  if (row.start === undefined) return Date.parse(row.end) >= from;
  const typed = Date.parse(row.start);
  return typed >= from - TYPED_SLACK_MS && (kept.end === undefined || typed <= Date.parse(kept.end) + TYPED_SLACK_MS);
}

/**
 * `record` with what a tool saw of agent `id` (run-facts S1): one row per id. A start on a row already there changes
 * nothing, a stop closes it, and a later stop, of an agent messaged after it stopped, moves its end. A start joins the
 * open row somebody typed for that agent. A stop with no start seen is no run: `record` itself comes back, as it does
 * whenever nothing changed.
 */
export function agentFact(record, { id, agent, slice, start, end }) {
  const agents = Array.isArray(record.agents) ? [...record.agents] : [];
  const at = agents.findIndex((row) => row.id === id);
  if (at === -1 && start === undefined) return record;
  if (at !== -1) {
    if (end === undefined) return record;
    agents[at] = { ...agents[at], end };
    return { ...record, agents };
  }
  const row = { agent: bare(agent), ...(slice === undefined ? {} : { slice }), start, id };
  const typed = agents.findLastIndex((kept) => kept.id === undefined && kept.end === undefined && sameRun(row, kept));
  if (typed === -1) agents.push(row);
  else agents[typed] = { ...row, ...(row.slice ?? agents[typed].slice ? { slice: row.slice ?? agents[typed].slice } : {}) };
  return { ...record, agents: agents.slice(-MAX_AGENT_ROWS) };
}

/**
 * `record` with `rows`, already checked by `agentRows`, laid over its agent rows, matched by agent and slice: a start then an end make
 * one row, laid on the newest row of that agent and slice. A start on a row that has ended is a new
 * run of it, a fix round, so it opens a row of its own. An end needs a start, sent beside it or kept
 * from an earlier call, and never before it.
 *
 * A row a tool already recorded (`id`) keeps the tool's times: the typed one only fills what no tool saw, its part or
 * its end (run-facts spec 6). An end typed late, for a run before the newest, closes the run it fits.
 */
export function agentTimes(record, rows) {
  const agents = Array.isArray(record.agents) ? [...record.agents] : [];
  rows.forEach((row, index) => {
    // The part it names first, so a typed row prefers its own part's run to one that names none.
    const named = agents.findLastIndex((kept) => kept.slice === row.slice && sameRun(kept, row));
    const seen = named !== -1 ? named : agents.findLastIndex((kept) => sameRun(kept, row));
    if (seen !== -1) {
      const { agent, start, id, slice = row.slice, end = row.end } = agents[seen];
      agents[seen] = { agent, ...(slice === undefined ? {} : { slice }), start, ...(end === undefined ? {} : { end }), id };
      return;
    }
    const newest = agents.findLastIndex((kept) => kept.id === undefined && sameAgent(kept, row));
    const at = newest !== -1 && row.start !== undefined && agents[newest].end !== undefined ? -1 : newest;
    const merged = at === -1 ? row : { ...agents[at], ...row };
    const name = `${row.agent}${row.slice === undefined ? '' : ` ${row.slice}`}`;
    if (merged.end !== undefined && merged.start === undefined) throw new TimesRefusal(`agents[${index}]: ${name}'s end needs a start`);
    if (merged.end !== undefined && Date.parse(merged.end) < Date.parse(merged.start)) throw new TimesRefusal(`agents[${index}]: ${name}'s end is before its start`);
    if (at === -1) agents.push(merged);
    else agents[at] = merged;
  });
  return { ...record, agents: agents.slice(-MAX_AGENT_ROWS) };
}

/** Each record's ms from the Gate 1 press to the gate2 post, for the records whose two stamps make a span. */
export function gateSpans(records) {
  return records
    .filter((record) => isInstant(record?.gate1At) && isInstant(record?.gate2At))
    .map((record) => Date.parse(record.gate2At) - Date.parse(record.gate1At))
    .filter((span) => span >= 0);
}

/** The median of `gateSpans(records)`, in ms; null when no record has a span. */
export function medianGate(records) {
  const spans = gateSpans(records).sort((a, b) => a - b);
  if (spans.length === 0) return null;
  const middle = Math.floor(spans.length / 2);
  return spans.length % 2 === 1 ? spans[middle] : (spans[middle - 1] + spans[middle]) / 2;
}
