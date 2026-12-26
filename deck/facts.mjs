/**
 * What the tools saw happen, written on the run record (run-facts S1; ADR run-facts): an agent started or stopped, or a
 * branch was pushed. One fact, one record, one write. Nobody types these, and nothing here is guessed: an agent that
 * dies keeps its row with no stop. The hooks post them (`hooks/run-facts.js`).
 *
 * Git is asked first, off the main thread; the store is then read, changed and written with no pause between, so two
 * facts at once both land.
 */
import { isYellowCrew, laneTicketOf } from './lane-ticket.mjs';
import { offMain } from './off-main.mjs';
import { agentFact } from './run-times.mjs';
import { repoKey, repoOf, storedRecord } from './runs.mjs';
import { mirrorRecord } from './server-tools.mjs';
import { announceChange, readJsonBody, sendJson } from './server-wait.mjs';
import { SliceRefusal, identifierOf, mergeSliceTable, phaseOf } from './status.mjs';
import { DeckRefusal, readDeck, writeDeck } from './store-core.mjs';
import { coPilotFor } from './store-runs.mjs';
import { deckSnapshot } from './store-snapshot.mjs';
import { writeTurn } from './write-line.mjs';

const AGENT_ID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const PART = /^S[1-9]\d{0,2}$/;
const line = (most) => (value) => typeof value === 'string' && value.trim() !== '' && value.length <= most;

/** What each kind carries beside `cwd`; a field marked `?` may be left out. */
const FIELDS = {
  spawned: { agentId: AGENT_ID, agentType: line(60), 'part?': PART, 'by?': AGENT_ID },
  stopped: { agentId: AGENT_ID, agentType: line(60) },
  pushed: { agentType: line(60), 'agentId?': AGENT_ID },
};

/** `fact`, or a refusal naming what is wrong with it. */
function checked(fact) {
  const fields = Object.hasOwn(FIELDS, fact?.kind ?? '') ? FIELDS[fact.kind] : null;
  if (fields === null) throw new DeckRefusal(`a fact's kind must be one of ${Object.keys(FIELDS).join(', ')}`);
  for (const [name, rule] of Object.entries({ cwd: line(4096), ...fields })) {
    const field = name.replace('?', '');
    if (fact[field] === undefined && name.endsWith('?')) continue;
    const fits = rule instanceof RegExp ? typeof fact[field] === 'string' && rule.test(fact[field]) : rule(fact[field]);
    if (!fits) throw new DeckRefusal(`that ${fact.kind} fact has no usable ${field}`);
  }
  return fact;
}

/** The directories `cwd`'s record may be filed under: itself, and the main checkout of a worktree. */
const homesOf = (cwd) => [...new Set([cwd, repoOf(cwd) ?? cwd])];

/**
 * The stored record entry a fact belongs to, or undefined: the one already holding its agent, else its parent's, else,
 * for the crew alone, the one of the ticket its lane works on.
 */
function entryOf(deck, fact) {
  const homes = homesOf(fact.cwd);
  const keys = homes.map(repoKey);
  const mine = (Array.isArray(deck.records) ? deck.records : []).filter((entry) => keys.includes(entry?.repo) && entry.record);
  const holding = (id) => id && mine.findLast(({ record }) => Array.isArray(record.agents) && record.agents.some((row) => row.id === id));
  if (!isYellowCrew(fact.agentType)) return undefined;
  const known = holding(fact.agentId) || holding(fact.by);
  if (known) return known;
  for (const home of homes) {
    const ticket = laneTicketOf(deck.items, home, fact.agentType, coPilotFor(home, deck));
    const entry = ticket && mine.findLast(({ record }) => record.ticket === ticket.id);
    if (entry) return entry;
  }
  return undefined;
}

/** The branches a part's work may be on: the one its row names, else the names its slice and its fix round get. */
function branchesOf(record, row) {
  if (row.branch) return [row.branch];
  const number = identifierOf(row.slice)?.slice(1);
  return number === undefined || !record.slug ? [] : [`slice/${record.slug}-s${number}`, `fix/${record.slug}-s${number}`];
}

/** Whether a part may still move: one that is built never goes back. */
const isOpenPart = (row) => phaseOf(row.state) !== 'done';

/** `record` with `rows` laid over its table, each `{ slice, state, branch?, sha? }`; a table the merge refuses stays as it was. */
function withRows(record, rows, now) {
  if (rows.length === 0) return record;
  try {
    const shas = new Map(rows.map((row) => [row.slice, row.sha]));
    const table = mergeSliceTable(record.slices, rows.map(({ sha, ...row }) => row), now);
    return { ...record, slices: table.map((row) => (shas.get(row.slice) ? { ...row, sha: shas.get(row.slice) } : row)) };
  } catch (err) {
    if (!(err instanceof SliceRefusal)) throw err;
    console.error(`[deck] a fact could not reach the table of ${record.slug}: ${err.message}`);
    return record;
  }
}

/** Each open part whose branch git holds a commit of that its row has not seen, as `pushed <sha7>`. */
function pushedRows(record, tips) {
  return (record.slices ?? []).filter(isOpenPart).flatMap((row) => {
    const branch = branchesOf(record, row).find((name) => tips[name]);
    if (branch === undefined || tips[branch] === row.sha) return [];
    return [{ slice: row.slice, state: `pushed ${tips[branch].slice(0, 7)}`, branch, sha: tips[branch] }];
  });
}

/** What git holds of the open parts' branches; a git that cannot answer has seen nothing, said in the log. */
async function look(cwd, record) {
  const branches = (record.slices ?? []).filter(isOpenPart).flatMap((row) => branchesOf(record, row));
  if (branches.length === 0) return {};
  try {
    return await offMain('./part-tips.mjs', 'remoteTips', cwd, branches);
  } catch (err) {
    console.error(`[deck] the branches of ${record.slug} could not be read: ${err.message}`);
    return {};
  }
}

/** `record` as `fact` leaves it: the same object when it changes nothing. */
function after(record, fact, tips, now) {
  const { kind, agentId: id } = fact;
  if (kind === 'spawned') {
    const slice = fact.part ?? record.agents?.find((row) => row.id === fact.by)?.slice;
    return agentFact(record, { id, agent: fact.agentType, slice, start: now });
  }
  const seen = kind === 'stopped' ? agentFact(record, { id, end: now }) : record;
  return withRows(seen, pushedRows(seen, tips), now);
}

/** Writes `fact` on the record it belongs to. Answers whether anything was recorded; a malformed fact is a `DeckRefusal`. */
export async function noteFact(given) {
  const fact = checked(given);
  const early = entryOf(deckSnapshot(), fact);
  if (!early) return false;
  let tips = {};
  if (fact.kind !== 'spawned') {
    tips = await look(fact.cwd, early.record);
    await writeTurn();
  }

  const deck = readDeck();
  const entry = entryOf(deck, fact);
  if (!entry) return false;
  const now = new Date().toISOString();
  const { record } = entry;
  const next = after(record, fact, tips, now);
  if (next === record) return false;
  entry.record = { ...storedRecord({ ...next, updatedAt: now }), ...(next.tests && { tests: next.tests }) };
  writeDeck(deck);

  // run.json names a slice's branch for `pilot integrate`, so it is written when a push gives a part one, and only then.
  const named = (table) => (table ?? []).filter((row) => row.branch).length;
  if (named(next.slices) > named(record.slices)) {
    try {
      await mirrorRecord(entry.record, fact.cwd);
    } catch (err) {
      console.error(`[deck] run.json of ${record.slug} was not written: ${err.message}`);
    }
  }
  return true;
}

/** `POST /api/fact`: behind the guards of every write; the pages are told only of a fact that was recorded. */
export async function factRoute(request, response) {
  const recorded = await noteFact(await readJsonBody(request));
  if (recorded) announceChange('fact');
  return sendJson(response, 200, { ok: true, recorded });
}
