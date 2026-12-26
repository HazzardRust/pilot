/**
 * A run record as something to read (run-facts S1, spec 3, 4): each part with its age and what it waits for, each agent
 * with its stop or when it was last heard, the last red check and the co-pilot's note. The one reading behind the web
 * deck, Rune and `pilot state`, so the three cannot disagree. It infers nothing: an agent with no stop has none.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';

import { isPlanned, startable } from './startable.mjs';
import { blockersOf, identifierOf, phaseOf, resolverOf } from './status.mjs';
import { relative } from './ui/js/time.mjs';

const { agentStampPath } = createRequire(import.meta.url)('../hooks/lib/deck.js');

/** When agent `id` last called a tool, to 30 seconds: its heartbeat stamp's time (`hooks/agent-roster.js`), or undefined. */
export function heardAt(id) {
  try {
    return fs.statSync(agentStampPath(id)).mtime.toISOString();
  } catch {
    return undefined; // no stamp: never heard on this machine, or swept a week later
  }
}

/** The parts, a waiting one naming each blocker that holds it. `startable` is the one rule for what waits. */
function partsOf(slices) {
  // A table written before blockers were checked may name a part that is not there; it holds nothing up.
  const resolve = resolverOf(slices);
  const rows = slices.map((row) => ({ ...row, after: blockersOf(row).filter((name) => resolve(name) !== undefined) }));
  const free = new Set(startable(rows, Infinity).map(({ slice }) => slice));
  return rows.map((row) => {
    const planned = isPlanned(row);
    const holding = planned && !free.has(row.slice) ? row.after.map(resolve).filter((from) => phaseOf(from.state) !== 'done') : [];
    const waits = holding.map((from) => `${identifierOf(from.slice) ?? from.slice} (${from.state || 'planned'})`).join(', ');
    return {
      slice: row.slice,
      state: String(row.state ?? ''),
      ...(row.at && { at: row.at }),
      ...(waits && { waits }),
      ...(planned && free.has(row.slice) && { ready: true }),
      ...(row.branch && { branch: row.branch }),
      ...(row.worktree && { worktree: row.worktree }),
    };
  });
}

/** The newest red run no later green one on its branch cleared; a part already built has no red check left. */
function redOf(tests, slices) {
  const built = new Set(slices.filter((row) => row.branch && phaseOf(row.state) === 'done').map((row) => row.branch));
  const last = new Map();
  for (const run of tests) if (!built.has(run?.branch)) last.set(run?.branch, run);
  const red = [...last.values()].filter((run) => run && run.exit !== 0).sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).at(-1);
  return red && { where: red.where, branch: red.branch, at: red.at };
}

const listOf = (value) => (Array.isArray(value) ? value : []);

/** `record` as its readable state; `heardAt` is a test's stand-in, and what a page passes so it opens no file itself. */
export function runState(record, { heardAt: heard = heardAt } = {}) {
  const slices = listOf(record?.slices);
  const agents = listOf(record?.agents).map(({ id, agent, slice, start, end }) => {
    const last = id === undefined ? undefined : heard(id);
    // Messaged after its stop, an agent works again: a tool call later than the stop says so (E2).
    const live = end === undefined || (last !== undefined && Date.parse(last) > Date.parse(end));
    return { agent, ...(slice && { slice }), start, ...(end && { stop: end }), ...(last && { heard: last }), live, ...(id === undefined && { typed: true }) };
  });
  const red = redOf(listOf(record?.tests), slices);
  return { ...(record?.note?.text && { note: record.note }), parts: partsOf(slices), agents, ...(red && { red }) };
}

/** `at` as an age in the page's own words: `now`, `12 mins ago`. */
export const ageOf = (at, now = Date.now()) => relative(now - Date.parse(at));

/** What is known of an agent with no stop: when it was last heard, never that it ended (L2). */
export const quietWords = (agent, age) => `${agent.heard ? `last heard ${age(agent.heard)}` : 'not heard yet'}, no stop recorded`;

/** The most agents with no stop a page lists; the rest are counted, and `pilot state` lists them all (A5). */
const MAX_QUIET = 8;

/** An agent and the part it is on. */
export const agentName = (agent) => [agent.agent, agent.slice].filter(Boolean).join(' ');

/**
 * What a part's row says under its state: how long ago that changed and what it waits for; '' when neither is known.
 * `age` words a stamp and `text` a stored string, so the page can draw a `<time>` and escape, and the window plain words.
 */
export const detailOf = (part, { age, text = String }) =>
  [part.at && age(part.at), part.waits && `waits for ${text(part.waits)}`].filter(Boolean).join(' · ');

/** What stands under the table: the note, each agent a tool saw start and nobody saw stop, and the last red check. */
export function factLines(state, { age, text = String }) {
  const open = state.agents.filter((agent) => agent.live && !agent.typed);
  const more = open.length - MAX_QUIET;
  return [
    ...(state.note ? [`Note: ${text(state.note.text)} (${age(state.note.at)})`] : []),
    ...open.slice(-MAX_QUIET).map((agent) => `${text(agentName(agent))}: started ${age(agent.start)}, ${quietWords(agent, age)}`),
    ...(more > 0 ? [`${more} more agent${more === 1 ? '' : 's'} with no stop recorded`] : []),
    ...(state.red ? [`Last red check: ${text(state.red.where)} on ${text(state.red.branch ?? 'no branch')}, ${age(state.red.at)}`] : []),
  ];
}
