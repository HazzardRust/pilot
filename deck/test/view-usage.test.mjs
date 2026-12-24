/**
 * rune-deck-ui S16 (spec 2): the header's usage line as data. Its segments are the ones the page's
 * header draws (`renderUsage`) for the same deck, read from the same state file the page's poll
 * reads. Every test owns its state file, pointed at by `PILOT_USAGE_FILE`.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registered } from '../testUtils.mjs';

const { usageView } = await import('../view/usage.mjs');
const { readUsage } = await import('../usage.mjs');
const { renderUsage } = await import('../ui/render-rail.mjs');
const { tabFor, tabsOf } = await import('../tabs.mjs');
const { repoKey } = await import('../runs.mjs');
const { lineText } = (await import('../../hooks/lib/usage-line.js')).default;
const { default: usageState } = await import('../../hooks/lib/usage-state.js');

const HOUR_MS = 60 * 60 * 1000;
const MINE = path.join(os.tmpdir(), 'pilot-view-usage-deck');
const AT = '2026-10-15T10:00:00.000Z';

function aStateFile(t, contents) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-view-usage-'));
  const file = path.join(dir, 'context-usage-state.json');
  const previous = process.env.PILOT_USAGE_FILE;
  process.env.PILOT_USAGE_FILE = file;
  t.after(() => {
    if (previous === undefined) delete process.env.PILOT_USAGE_FILE;
    else process.env.PILOT_USAGE_FILE = previous;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  if (contents !== null) fs.writeFileSync(file, JSON.stringify(contents));
}

/** This deck's entry as the writer's own `nextDecks` makes it from a status-line count. */
const decksWith = (count) =>
  usageState.nextDecks({}, { sessionId: 'sess-mine', dir: repoKey(MINE), ctx: null, ...count }, Date.now());

/** Shaped as `hooks/context-usage-statusline.js` writes it: whole-second resets, a `decks` map. */
const aSnapshot = (count = { tokens: 172620, window: 1000000 }) => ({
  ctx: 74,
  session: { pct: 47, resetsAt: Math.floor((Date.now() + 2.5 * HOUR_MS) / 1000) },
  weekly: { pct: 91, resetsAt: Math.floor((Date.now() + 3 * 24 * HOUR_MS) / 1000) },
  decks: decksWith(count),
});

for (const [what, count, ctx] of [
  ['a count with no percentage of the window', { tokens: 172620, window: 1000000 }, 'ctx 66% 173k tok'],
  ['a small window, whose mark is scaled', { tokens: 172620, window: 200000 }, 'ctx 103% 173k tok'],
  ['an entry with no count', { ctx: 19 }, 'ctx unknown'],
]) {
  test(`${what} reads ${ctx}`, (t) => {
    aStateFile(t, aSnapshot(count));

    assert.equal(lineText(usageView(reads(), { run: MINE }).line), `${ctx} - ses 47% 2h 29m - wk 91% 2d 23h`);
  });
}

const aRun = registered({ id: 'run_000000000001', repo: MINE, name: 'kettle', pid: process.pid, startedAt: AT, slices: [] });

/** No run is the overview: a single live tab would be landed on instead (`landingFor`). */
const reads = (runs = [aRun]) => ({
  seq: 1,
  items: [],
  runs,
  numbers: {},
  agents: {},
  added: [],
  lanes: { coPilots: {}, switches: {}, records: [] },
  held: [],
  alerts: {},
});

/** The segments the page's header draws for `run`, in order. */
const pageKeys = (run) => {
  const r = reads();
  const tab = run === null ? null : tabFor(tabsOf(r.runs, r.items, r.agents, r.added, r.lanes), run);
  return [...renderUsage(tab).matchAll(/data-usage="(\w+)"/g)].map(([, key]) => key);
};
const keysOf = (view) => view.line.map((segment) => segment.key);

test("the view carries the chosen tab's line, segment for segment what the route answers", (t) => {
  aStateFile(t, aSnapshot());
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });

  const view = usageView(reads(), { run: MINE });

  assert.deepEqual(view, readUsage(MINE));
  assert.deepEqual(keysOf(view), ['ctx', 'ses', 'wk']);
  assert.deepEqual(pageKeys(MINE), keysOf(view));
  assert.deepEqual(usageView(reads(), {}), view, 'no run named lands on the one live tab');
});

test("a thread opened from the overview carries its own deck's ctx", (t) => {
  aStateFile(t, aSnapshot());
  const thread = { ...reads(), items: [{ id: 'itm_000000000001', repo: MINE, kind: 'question', state: 'open', messages: [], createdAt: AT }] };

  const view = usageView(thread, { screen: 'thread', id: 'itm_000000000001', run: '' });

  assert.deepEqual(keysOf(view), ['ctx', 'ses', 'wk']);
});

test('the overview has no ctx, as the page draws none there', (t) => {
  aStateFile(t, aSnapshot());

  const view = usageView(reads([]), { run: null });

  assert.equal(lineText(view.line), 'ses 47% 2h 29m - wk 91% 2d 23h');
  assert.deepEqual(pageKeys(null), keysOf(view));
});

test('a state file never written gives three unknown segments', (t) => {
  aStateFile(t, null);

  assert.equal(lineText(usageView(reads(), { run: MINE }).line), 'ctx unknown - ses unknown - wk unknown');
});
