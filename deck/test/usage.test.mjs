/**
 * Slice S11 of deck-usability: live usage on the page (spec 11, D16).
 *
 * The figures come out of `~/.claude/context-usage-state.json`, which the
 * status-line hook writes and nothing here ever does. That single fact decides
 * how this file is written: the reader is tested against a *scratch* copy of
 * that file, never the real one, and every one of its shapes is a shape the
 * deck did not choose and cannot prevent — absent, empty, half-written, a
 * number where an object should be, a reset time no calendar can hold. The
 * claim under all of them is the same: a reading the deck does not have is
 * "unknown", and never a throw and never a 500 (D16, the slice's prohibitions).
 *
 * Three levels, because the slice has three parts.
 *
 * `readUsage` is a claim about a file, so it runs against real files in a
 * temporary directory, pointed at by `PILOT_USAGE_FILE`.
 *
 * `GET /api/usage` is a claim about a status code and a body, so it runs
 * against a real HTTP server on an ephemeral port, including the one thing
 * D16 forbids outright — a reading cached across two requests.
 *
 * "the page shows them and polls every 30 s" is a claim about the browser, so
 * `deck/ui/js/usage.mjs` is imported and installed against the least DOM it
 * touches (L11), after the rest of the page, the way `deck/ui/js/deck.mjs`
 * installs the two on a real page.
 *
 * Nothing here may touch the real store, the real state file or port 4321:
 * this machine runs a real deck and a real status line.
 */

import './no-open.mjs';

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { aSandbox, deckOnAPort, loadPage, tempDeck } from '../testUtils.mjs';
import { install as installUsage } from '../ui/js/usage.mjs';

const usageModule = await import('../usage.mjs');
const { readUsage, readSnapshot } = usageModule;
const { statePath } = (await import('../../hooks/lib/usage-state.js')).default;
const { usageLine, lineText } = (await import('../../hooks/lib/usage-line.js')).default;
const { repoKey } = await import('../runs.mjs');
const { renderUsage } = await import('../ui/render-rail.mjs');
const { renderDeckPage, renderHomePage, renderThreadPage } = await import('../ui/render.mjs');

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const STATUS_LINE = fileURLToPath(new URL('../../hooks/context-usage-statusline.js', import.meta.url));

/**
 * A scratch state file for one test, and `PILOT_USAGE_FILE` pointing at it.
 * Returns the writer: `state(null)` is the file never written at all, which is
 * the ordinary case on a machine whose status line has not run yet.
 */
function aStateFile(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-usage-'));
  const file = path.join(dir, 'context-usage-state.json');
  const previous = process.env.PILOT_USAGE_FILE;
  process.env.PILOT_USAGE_FILE = file;
  t.after(() => {
    if (previous === undefined) delete process.env.PILOT_USAGE_FILE;
    else process.env.PILOT_USAGE_FILE = previous;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return (contents) => {
    if (contents === null) fs.rmSync(file, { force: true });
    else fs.writeFileSync(file, typeof contents === 'string' ? contents : JSON.stringify(contents));
    return file;
  };
}

/** Whole seconds, because that is the unit the hook writes `resetsAt` in. */
const epoch = (ms) => Math.floor(ms / 1000);

/**
 * Two decks on one machine, which is what spec 31 is about: the file's top
 * level is whichever status line refreshed last — here the *other* deck's — and
 * each deck's own reading is in the `decks` map beside it (L31).
 */
const THE_DECK = path.join(os.tmpdir(), 'pilot-usage-deck');
const ANOTHER_DECK = path.join(os.tmpdir(), 'pilot-usage-neighbour');

/** One entry of that map: a session's count, in thousands, and when its status line wrote it (ADR 0264: no percentage). */
const anEntry = (k, agoMs = 0) => ({ ctx: null, tokens: k * 1000, at: new Date(Date.now() - agoMs).toISOString() });

const UNKNOWN = 'ctx unknown - ses unknown - wk unknown';

/** The whole line, and one segment of it, as text; null for a segment the line does not have. */
const lineOf = (deck) => lineText(readUsage(deck).line);
const segmentOf = (line, key) => {
  const found = line.find((segment) => segment.key === key);
  return found ? lineText([found]) : null;
};
const ctxOf = (deck) => segmentOf(readUsage(deck).line, 'ctx');

/** A `decks` map as the status line writes it (L1): one session per directory, keyed by its id, the folder on the entry. */
const decksOf = (entries) =>
  Object.fromEntries(Object.entries(entries).map(([dir, entry], i) => [`sess-${i}`, { dir: repoKey(dir), ...entry }]));

/** A snapshot shaped exactly as `hooks/context-usage-statusline.js` writes one. */
const aSnapshot = () => ({
  ctx: 74,
  session: { pct: 47, resetsAt: epoch(Date.now() + 2 * HOUR_MS + 90_000) },
  weekly: { pct: 7, resetsAt: epoch(Date.now() + 7 * 24 * HOUR_MS + 90_000) },
  session_id: '52c1095e-8427-40c9-8aa5-228f09bd8e81',
  decks: decksOf({ [THE_DECK]: anEntry(19), [ANOTHER_DECK]: anEntry(74) }),
});

// --- the reader -------------------------------------------------------------

/** What the status line prints for `payload`, its colours removed, the state file written on the way. */
const printed = (payload) =>
  execFileSync(process.execPath, [STATUS_LINE], { input: JSON.stringify(payload), encoding: 'utf8', windowsHide: true })
    .replace(/\u001b\[[\d;]*m/g, '');

test('one reading, one text: the deck says the line the terminal printed', (t) => {
  aStateFile(t);
  // Half a minute past the whole one, so the two readings fall in the same minute.
  const resets = (ms) => epoch(Date.now() + ms + 30_000);
  const line = printed({
    session_id: 'sess-printed',
    workspace: { project_dir: THE_DECK },
    context_window: { context_window_size: 1_000_000, current_usage: { input_tokens: 245_000 } },
    rate_limits: {
      five_hour: { used_percentage: 5, resets_at: resets(4 * HOUR_MS + 13 * MINUTE_MS) },
      seven_day: { used_percentage: 13, resets_at: resets(67 * HOUR_MS) },
    },
  });

  assert.equal(line, 'ctx 94% 245k tok - ses 5% 4h 13m - wk 13% 2d 19h');
  assert.equal(lineOf(THE_DECK), line);
});

test('the answer is the line and nothing else: no session id, no other folder', (t) => {
  const write = aStateFile(t);
  const snapshot = aSnapshot();
  write(snapshot);

  const answer = readUsage(THE_DECK);

  assert.deepEqual(Object.keys(answer), ['line']);
  const sent = JSON.stringify(answer);
  for (const id of [snapshot.session_id, ...Object.keys(snapshot.decks)]) assert.ok(!sent.includes(id), id);
});

for (const [name, contents] of [
  ['that is not there', null],
  ['that is empty', ''],
  // Caught mid-write, or written by a build that held something else there.
  ['that is malformed', '{"ctx":19,"sess'],
  ['holding something that is not an object', '19'],
]) {
  test(`a state file ${name} is unknown, not a throw`, (t) => {
    aStateFile(t)(contents);

    assert.equal(lineOf(THE_DECK), UNKNOWN);
  });
}

test('a reading the file does not carry is unknown, and the ones it carries still answer', (t) => {
  // The shape the hook writes before any API response, and on the auth modes that carry no rate limits.
  aStateFile(t)({ ctx: null, session: null, weekly: null, decks: decksOf({ [THE_DECK]: anEntry(62) }) });

  assert.equal(lineOf(THE_DECK), 'ctx 23% 62k tok - ses unknown - wk unknown');
});

test('a figure that is not a number is unknown rather than read as zero', (t) => {
  aStateFile(t)({
    ctx: null,
    session: { pct: null, resetsAt: epoch(Date.now()) },
    weekly: {},
    decks: decksOf({ [THE_DECK]: { ...anEntry(0), tokens: '19000' } }),
  });

  assert.equal(lineOf(THE_DECK), UNKNOWN);
});

test('a limit with no reset time keeps its percentage', (t) => {
  aStateFile(t)({ ctx: null, session: { pct: 47 }, weekly: { pct: 7, resetsAt: null } });

  assert.equal(lineOf(THE_DECK), 'ctx unknown - ses 47% - wk 7%');
});

// --- whose `ctx` it is (spec 31, L31, L33, A11) ------------------------------

test('a deck is answered its own session’s reading and never the last writer’s', (t) => {
  const write = aStateFile(t);
  write(aSnapshot());

  assert.equal(lineOf(THE_DECK), 'ctx 7% 19k tok - ses 47% 2h 1m - wk 7% 7d 0h');
  assert.equal(lineOf(ANOTHER_DECK), 'ctx 28% 74k tok - ses 47% 2h 1m - wk 7% 7d 0h', 'its own ctx, the same limits');
});

test('two repositories with one name each read their own ctx', (t) => {
  const [work, home] = ['work', 'home'].map((parent) => path.join(os.tmpdir(), 'pilot-usage', parent, 'app'));
  aStateFile(t)({ decks: decksOf({ [work]: anEntry(19), [home]: anEntry(74) }) });

  assert.deepEqual([ctxOf(work), ctxOf(home)], ['ctx 7% 19k tok', 'ctx 28% 74k tok']);
});

test('a deck the map says nothing about has an unknown ctx, not the file’s top-level one', (t) => {
  const write = aStateFile(t);
  write(aSnapshot());

  assert.equal(
    lineOf(path.join(os.tmpdir(), 'pilot-usage-never-run')),
    'ctx unknown - ses 47% 2h 1m - wk 7% 7d 0h',
  );
});

test('a page that names no deck gets no ctx segment, and keeps the two that are the account’s', (t) => {
  const write = aStateFile(t);
  write(aSnapshot());

  // The overview, which has no one session and so no context window to show.
  for (const nothing of [undefined, null, '', '   ']) {
    assert.equal(lineOf(nothing), 'ses 47% 2h 1m - wk 7% 7d 0h', `\`${String(nothing)}\` names no deck`);
  }
});

test('a snapshot written before the map existed answers nothing, rather than one deck’s number for all of them', (t) => {
  aStateFile(t)({ ctx: 19, session: null, weekly: null, session_id: 'sess-a' });

  assert.equal(ctxOf(THE_DECK), 'ctx unknown', 'that figure was some session’s, and not this deck’s');
});

test('an entry past the staleness window is no reading, and one inside it still is', (t) => {
  const stale = path.join(os.tmpdir(), 'pilot-usage-yesterday');
  const parked = path.join(os.tmpdir(), 'pilot-usage-lunch');
  aStateFile(t)({ decks: decksOf({ [stale]: anEntry(88, 13 * HOUR_MS), [parked]: anEntry(33, 11 * HOUR_MS) }) });

  assert.equal(ctxOf(stale), 'ctx unknown', 'twelve hours is the window (A11), and this is past it');
  assert.equal(ctxOf(parked), 'ctx 12% 33k tok', 'a session parked over a meeting still shows what it last read');
});

test('a ctx says when it stops being true: twelve hours after its status line wrote it', (t) => {
  const entry = anEntry(19, HOUR_MS);
  aStateFile(t)({ decks: decksOf({ [THE_DECK]: entry }) });

  const [ctx] = readUsage(THE_DECK).line;
  assert.equal(ctx.until, Date.parse(entry.at) + 12 * HOUR_MS);
});

test('an entry with no time on it, or a time that is not one, is no reading', (t) => {
  aStateFile(t)({ decks: decksOf({ [THE_DECK]: { tokens: 42000 }, [ANOTHER_DECK]: { tokens: 42000, at: 'whenever' } }) });

  assert.deepEqual([ctxOf(THE_DECK), ctxOf(ANOTHER_DECK)], ['ctx unknown', 'ctx unknown'], 'liveness is what the entry is for (L33)');
});

test('a map that is not a map, and an entry that is not an entry, are no reading and no throw', (t) => {
  const write = aStateFile(t);
  for (const decks of [null, 'nonsense', 7, { [repoKey(THE_DECK)]: 42 }]) {
    write({ ctx: 19, session: null, weekly: null, decks });
    assert.equal(ctxOf(THE_DECK), 'ctx unknown', `\`${JSON.stringify(decks)}\` is not evidence`);
  }
});

test('the deck is found however the path that asks for it is spelled', (t) => {
  const write = aStateFile(t);
  write(aSnapshot());

  // The three processes that write a directory — the session, the hook and the
  // user's address bar — agree on the characters and not always on the
  // separators, or on Windows the case. `repoKey` is the one spelling, and the
  // reader looks up through it rather than on the string it was handed.
  for (const spelling of [
    THE_DECK + path.sep,
    path.join(THE_DECK, 'x', '..'),
    process.platform === 'win32' ? THE_DECK.toUpperCase() : THE_DECK,
  ]) {
    assert.equal(ctxOf(spelling), 'ctx 7% 19k tok', `\`${spelling}\` is the same deck`);
  }
});

test('with PILOT_USAGE_FILE unset, the file is the one the status line writes', (t) => {
  const previous = process.env.PILOT_USAGE_FILE;
  delete process.env.PILOT_USAGE_FILE;
  t.after(() => {
    if (previous === undefined) delete process.env.PILOT_USAGE_FILE;
    else process.env.PILOT_USAGE_FILE = previous;
  });

  assert.equal(statePath(), path.join(os.homedir(), '.claude', 'context-usage-state.json'));
});

// --- the route --------------------------------------------------------------

/** The route as the page asks it: `?run=` is the deck the page is showing (L32). */
const usageOf = (base, deck) =>
  `${base}/api/usage${deck === undefined ? '' : `?run=${encodeURIComponent(deck)}`}`;

test('GET /api/usage answers the line per deck, and the overview its two', async (t) => {
  const write = aStateFile(t);
  write(aSnapshot());
  const base = await deckOnAPort(t);
  const ask = async (deck) => {
    const answer = await fetch(usageOf(base, deck));
    assert.equal(answer.status, 200);
    assert.equal(answer.headers.get('content-type'), 'application/json; charset=utf-8');
    const body = await answer.json();
    assert.deepEqual(Object.keys(body), ['line'], 'a page that asked about one deck is told about one deck');
    return lineText(body.line);
  };

  assert.equal(await ask(THE_DECK), 'ctx 7% 19k tok - ses 47% 2h 1m - wk 7% 7d 0h');
  assert.equal(await ask(ANOTHER_DECK), 'ctx 28% 74k tok - ses 47% 2h 1m - wk 7% 7d 0h');
  assert.equal(await ask(), 'ses 47% 2h 1m - wk 7% 7d 0h');
});

test('a state file that is not there leaves the route answering, so the page keeps working', async (t) => {
  aStateFile(t)(null);
  const base = await deckOnAPort(t);

  const answer = await fetch(usageOf(base, THE_DECK));

  assert.equal(answer.status, 200, 'a file the deck does not own being absent is not the deck failing');
  assert.equal(lineText((await answer.json()).line), UNKNOWN);
});

test('the file is read again on every request and never cached across two of them', async (t) => {
  const write = aStateFile(t);
  const base = await deckOnAPort(t);
  const ask = async (k) => {
    write({ decks: decksOf({ [THE_DECK]: anEntry(k) }) });
    return segmentOf((await (await fetch(usageOf(base, THE_DECK))).json()).line, 'ctx');
  };

  assert.equal(await ask(19), 'ctx 7% 19k tok');
  assert.equal(await ask(83), 'ctx 31% 83k tok', 'a cached reading is a page that disagrees with the status line (D16)');
});

// --- the readout on the page ------------------------------------------------

/**
 * The header, which is the part of a page no live region covers — and, usefully
 * here, the part that does not hold the page's script, so a claim
 * about the markup cannot accidentally be read off the script's own source.
 */
const headerOf = (html) => html.match(/<header>([\s\S]*?)<\/header>/)[1];

const readoutOf = (header) => (header.match(/<p class="usage"[^>]*>[\s\S]*?<\/p>/) ?? [''])[0];

/** The one live region a header holds: slice 4's strip of runs. */
const stripOf = (header) => (header.match(/<nav[^>]*data-live[^>]*>[\s\S]*?<\/nav>/) ?? [''])[0];

/** The deck token the server puts on the readout, or null where it put none (L32). */
const tokenOf = (readout) =>
  (readout.match(/<p class="usage" data-run="([^"]*)"/) ?? [null, null])[1];

const A_REPO = path.join('D:', 'work', 'pilot');

/** A live run on `A_REPO`, which is what makes that repository a tab. */
const aRun = () => ({
  id: 'run_000000000001',
  repo: A_REPO,
  name: 'pilot',
  pid: process.pid,
  startedAt: new Date().toISOString(),
});

const aThread = () => ({
  id: 'itm_1',
  kind: 'question',
  title: 'a question',
  body: 'a body',
  repo: A_REPO,
  postedAt: new Date().toISOString(),
});

for (const [name, page] of [
  ['the home screen', () => renderHomePage([], [aRun()], A_REPO)],
  ['every item the deck has held', () => renderDeckPage([], [aRun()])],
  ['a thread', () => renderThreadPage(aThread(), [], [aRun()])],
]) {
  test(`${name} carries the line, in the header and outside every region a change replaces`, () => {
    const header = headerOf(page());
    const readout = readoutOf(header);

    assert.deepEqual([...readout.matchAll(/data-usage="(\w+)"/g)].map(([, key]) => key), ['ctx', 'ses', 'wk']);
    assert.ok(!stripOf(header).includes('data-usage'), 'inside the live region, a change would replace it (D1)');
    assert.ok(
      !readout.includes('data-live'),
      'the readout is not itself a live region: the swap must not be able to reach it (D1)',
    );
    assert.equal(
      tokenOf(readout),
      A_REPO,
      'and it carries the deck it is a page of, which is the one the script polls for (L32)',
    );
  });
}

// --- whose readout it is (L32) ----------------------------------------------

test('the overview carries no deck token and no ctx segment at all', () => {
  // Two live runs, so the deck opens on the overview rather than landing on the
  // sole one (D11 of run-tabs). The overview is every deck at once and has no
  // one session, so there is no context window it could honestly show.
  const theirs = { ...aRun(), id: 'run_000000000002', repo: path.join('D:', 'work', 'kettle') };
  const readout = readoutOf(headerOf(renderHomePage([], [aRun(), theirs], null)));

  assert.equal(tokenOf(readout), null, 'no deck, so no token');
  assert.equal(nodesOf(readout).textContent, 'ses unknown - wk unknown', 'and no leading dash');
});

test('a thread whose repository no run has registered shows no ctx segment either', () => {
  // The same answer `tabFor` gives everywhere else: no tab, so no deck, so no
  // figure — never the machine's last one (spec 31).
  const orphan = { ...aThread(), repo: path.join('D:', 'work', 'long-gone') };
  const readout = readoutOf(headerOf(renderThreadPage(orphan, [], [aRun()])));

  assert.equal(tokenOf(readout), null);
  assert.equal(nodesOf(readout).textContent, 'ses unknown - wk unknown');
});

// --- the browser ------------------------------------------------------------

/**
 * The least DOM the readout needs, built from the markup `renderUsage` really
 * draws, so the page's script fills the server's own line and not a stand-in for it.
 */
function aNode(tag, attributes = '', parent = null) {
  const held = Object.fromEntries([...attributes.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, name, value]) => [name, value]));
  const node = {
    tag,
    parent,
    children: [],
    className: held.class ?? '',
    dataset: Object.fromEntries(
      Object.entries(held).filter(([name]) => name.startsWith('data-')).map(([name, value]) => [name.slice(5), value]),
    ),
    get textContent() {
      return node.children.map((child) => (typeof child === 'string' ? child : child.textContent)).join('');
    },
    set textContent(text) {
      node.children = [String(text)];
    },
    all: () => node.children.filter((child) => typeof child !== 'string').flatMap((child) => [child, ...child.all()]),
    querySelector: (wanted) => node.all().find((child) => child.tag === wanted) ?? null,
  };
  return node;
}

function nodesOf(html) {
  const root = aNode('root');
  let at = root;
  for (const [, close, tag, attributes, text] of html.matchAll(/<(\/?)(\w+)([^>]*)>|([^<]+)/g)) {
    if (text !== undefined) at.children.push(text);
    else if (close) at = at.parent;
    else {
      const node = aNode(tag, attributes, at);
      at.children.push(node);
      at = node;
    }
  }
  return root.children[0];
}

/**
 * A page with the script running on it: the readout the server draws for `tab`,
 * the answer the deck gives it, and the timers it asks for — fired by hand here
 * rather than waited thirty seconds for. `null` is a page of no deck, and
 * `undefined` one with no readout at all.
 */
function aPage(tab) {
  const drawn = (of) => (of === undefined ? null : nodesOf(renderUsage(of)));
  let readout = drawn(tab);
  const timers = [];
  const waiting = [];

  const document = {
    activeElement: null,
    querySelectorAll(selector) {
      if (readout === null) return [];
      if (selector === '[data-usage]') return readout.all().filter((node) => node.dataset.usage !== undefined);
      // The deck this page is of, which the server put on the readout.
      if (selector === '.usage[data-run]') return readout.dataset.run === undefined ? [] : [readout];
      return [];
    },
    addEventListener() {},
  };

  const sandbox = aSandbox({
    document,
    setInterval: (run, ms) => {
      timers.push({ run, ms });
      return timers.length;
    },
    asked: [],
    fetch: (...args) => {
      sandbox.asked.push(args[0]);
      return new Promise((resolve, reject) => {
        waiting.push({ resolve, reject });
      });
    },
  });

  loadPage(sandbox);
  const { ask } = installUsage(sandbox);

  const settled = async () => {
    for (let turn = 0; turn < 3; turn += 1) {
      await new Promise((resolve) => setImmediate(resolve));
    }
  };

  return {
    timers,
    asked: sandbox.asked,
    ask,
    /** The timer the usage poll runs on. */
    poll: () => timers.find((timer) => timer.ms === 30_000),
    /** What the header reads, and each percentage with the class its colour comes from. */
    text: () => readout.textContent,
    bands: () => readout.all().filter((node) => node.tag === 'strong').map((node) => [node.textContent, node.className]),
    /** The deck answers the request in flight with this body. */
    async answer(body) {
      waiting.at(-1).resolve({ ok: true, json: () => Promise.resolve(body) });
      await settled();
    },
    /** The daemon went away mid-request. */
    async refuse() {
      waiting.at(-1).reject(new Error('the deck went away'));
      await settled();
    },
    /** A move in place put another page's readout in the header. */
    swap(next) {
      readout = drawn(next);
    },
  };
}

const A_TAB = { repo: A_REPO };

/** The route's answer for one reading: `tokens` null is a session with no figure, absent a page of no deck. */
const anAnswer = ({ tokens, session = null, weekly = null } = {}) => ({
  line: usageLine(
    {
      ctx: tokens === undefined ? undefined : tokens && { tokens, window: 1_000_000, at: Date.now() },
      session,
      weekly,
    },
    Date.now(),
  ),
});
const aLimit = (pct, ms) => ({ pct, resetsAt: Date.now() / 1000 + ms / 1000 });
const theTickets = () => ({
  tokens: 245_000,
  session: aLimit(5, 4 * HOUR_MS + 13 * MINUTE_MS),
  weekly: aLimit(13, 67 * HOUR_MS),
});

/** The page and the reading share one pinned clock, so only `tick` passes time. */
const pinTheClock = (t) => t.mock.timers.enable({ apis: ['Date'], now: Date.now() });

test('before the first poll every segment is unknown, and none is coloured', () => {
  const page = aPage(A_TAB);

  assert.equal(page.text(), UNKNOWN);
  assert.deepEqual(page.bands(), [['', ''], ['', ''], ['', '']]);
  assert.deepEqual(page.asked, [`/api/usage?run=${encodeURIComponent(A_REPO)}`], 'the tab the server named (L32), at once');
});

test('the page draws the line the deck answers, each percentage in its band, and again every 30 s', async (t) => {
  pinTheClock(t);
  const page = aPage(A_TAB);

  await page.answer(anAnswer(theTickets()));
  assert.equal(page.text(), 'ctx 94% 245k tok - ses 5% 4h 13m - wk 13% 2d 19h');
  assert.deepEqual(page.bands(), [['94%', 'usage-warm'], ['5%', 'usage-fine'], ['13%', 'usage-fine']]);

  page.poll().run();
  assert.deepEqual(page.asked, [page.asked[0], page.asked[0]], 'the same deck');
  await page.answer(anAnswer({ tokens: 91_000, session: { pct: 47 } }));
  assert.equal(page.text(), 'ctx 35% 91k tok - ses 47% - wk unknown', 'a figure gone unknown says so, a limit with no reset has no time');
  assert.deepEqual(page.bands()[2], ['', ''], 'an unknown reading is not a green one');
});

test('a tab whose session has no reading says ctx unknown, and its figure when it reports', async () => {
  const page = aPage(A_TAB);

  await page.answer(anAnswer({ tokens: null, session: { pct: 47 } }));
  assert.equal(page.text(), 'ctx unknown - ses 47% - wk unknown');

  page.poll().run();
  await page.answer(anAnswer({ tokens: 27_000 }));
  assert.equal(page.text(), 'ctx 10% 27k tok - ses unknown - wk unknown');
});

test('a page of no deck asks the plain route and draws ses and wk only', async (t) => {
  pinTheClock(t);
  const page = aPage(null);

  assert.deepEqual(page.asked, ['/api/usage']);
  await page.answer(anAnswer({ ...theTickets(), tokens: undefined }));
  assert.equal(page.text(), 'ses 5% 4h 13m - wk 13% 2d 19h');
});

test('a reset already past is unknown, with no time', async () => {
  const page = aPage(A_TAB);

  await page.answer(anAnswer({ tokens: null, session: aLimit(89, -HOUR_MS), weekly: aLimit(12, -1) }));

  assert.equal(page.text(), UNKNOWN);
});

test('ctx past the mark is the plain red, a limit from 95% the red-backed one', async () => {
  const page = aPage(A_TAB);

  await page.answer(anAnswer({ tokens: 300_000, session: { pct: 94 }, weekly: { pct: 95 } }));

  assert.deepEqual(page.bands(), [['115%', 'usage-high'], ['94%', 'usage-high'], ['95%', 'usage-critical']]);
});

test('a deck that stops answering leaves the last line, and each segment goes unknown at its own end', async (t) => {
  pinTheClock(t);
  const page = aPage(A_TAB);
  await page.answer(anAnswer(theTickets()));
  const last = page.text();

  page.poll().run();
  await page.refuse();
  assert.equal(page.text(), last, 'a page that blanked itself on every failed request would say less than it knows');

  page.poll().run();
  await page.answer({ error: 'the store cannot be read' });
  assert.equal(page.text(), last, 'nor is an error the deck words a reading');

  t.mock.timers.tick(4 * HOUR_MS + 13 * MINUTE_MS);
  page.poll().run();
  assert.equal(page.text(), 'ctx 94% 245k tok - ses unknown - wk 13% 2d 19h', 'the session limit has reset');
  assert.deepEqual(page.bands()[1], ['', '']);

  t.mock.timers.tick(8 * HOUR_MS);
  page.poll().run();
  assert.equal(page.text(), 'ctx unknown - ses unknown - wk 13% 2d 19h', 'and the context is twelve hours old');
});

test('after a move to another tab the page asks for that tab, and never draws the old one`s answer', async () => {
  const page = aPage(A_TAB);
  const another = path.join('D:', 'work', 'kettle');

  page.swap({ repo: another });
  await page.answer(anAnswer({ tokens: 245_000 }));
  assert.equal(page.text(), UNKNOWN, 'the answer was asked for the tab the user left');

  page.ask();
  assert.equal(page.asked.at(-1), `/api/usage?run=${encodeURIComponent(another)}`);
  await page.answer(anAnswer({ tokens: 27_000 }));
  assert.equal(page.text(), 'ctx 10% 27k tok - ses unknown - wk unknown');
});

test('a page with no readout on it asks the API for nothing', () => {
  const page = aPage(undefined);

  assert.deepEqual(page.asked, [], 'nothing to fill is nothing to ask for');
  assert.equal(page.poll(), undefined, 'and no timer to ask on');
});

// --- an expired limit -------------------------------------------------------

test('an expired limit is gone from the deck', (t) => {
  const write = aStateFile(t);
  write({
    ...aSnapshot(),
    session: { pct: 70, resetsAt: epoch(Date.now()) - 1 },
  });

  assert.equal(lineOf(THE_DECK), 'ctx 7% 19k tok - ses unknown - wk 7% 7d 0h', 'the live one beside it stays');
  assert.equal(readSnapshot().snapshot.session, null, 'and the usage log is told the same');
});

// --- one entry per session (status-line-truth S2, L1, L7) ----------------------

test('the usage log holds folders, not sessions', (t) => {
  const write = aStateFile(t);
  const older = '2979bd59-0000-4000-8000-0000000000aa';
  const newer = '2979bd59-0000-4000-8000-0000000000bb';
  write({
    ctx: null,
    session: null,
    weekly: null,
    session_id: newer,
    decks: {
      [older]: { dir: repoKey(THE_DECK), ctx: 30, at: new Date(Date.now() - 60000).toISOString() },
      [newer]: { dir: repoKey(THE_DECK), ctx: 55, at: new Date(Date.now() - 1000).toISOString() },
      [repoKey(ANOTHER_DECK)]: anEntry(74),
    },
  });

  const { snapshot } = readSnapshot();
  assert.deepEqual(snapshot.decks, { [repoKey(THE_DECK)]: 55 }, 'one folder key, the newest session\'s ctx; an old folder-keyed entry is no figure (A4)');
  const line = JSON.stringify(snapshot);
  assert.ok(!line.includes(older) && !line.includes(newer), 'no session id in the log (ADR 0043)');
});

test('a run\'s owners are the sessions of the runs in its folder', () => {
  const runs = [
    { repo: THE_DECK, session: 'sess-a' },
    { repo: `${THE_DECK}${path.sep}`, session: 'sess-b' },
    { repo: ANOTHER_DECK, session: 'sess-c' },
    { repo: ANOTHER_DECK },
  ];
  const { runOwners } = usageModule;
  assert.deepEqual(runOwners(THE_DECK, runs), { owners: ['sess-a', 'sess-b'], owned: ['sess-a', 'sess-b', 'sess-c'] });
  assert.deepEqual(runOwners('', runs).owners, [], 'a blank folder owns nothing');
});

test('a dismissed sibling run\'s newer entry never shows on the owner\'s tab', async (t) => {
  tempDeck(t);
  const { dismissRun, registerRun } = await import('../store.mjs');
  registerRun({ repo: THE_DECK, pid: process.pid, session: 'sess-own' });
  dismissRun(registerRun({ repo: THE_DECK, pid: process.ppid, session: 'sess-sib' }).id);
  const write = aStateFile(t);
  write({
    ctx: null, session: null, weekly: null,
    decks: {
      'sess-own': { dir: repoKey(THE_DECK), ...anEntry(19, 60000) },
      'sess-sib': { dir: repoKey(THE_DECK), ...anEntry(74, 1000) },
    },
  });

  assert.equal(ctxOf(THE_DECK), 'ctx 7% 19k tok', 'the owner\'s, though the dismissed sibling wrote later');
});

test('the tab, the posted row and the chain read one entry through countFor (status-line-truth S5)', async (t) => {
  tempDeck(t);
  const { dismissRun, registerRun } = await import('../store.mjs');
  const { postedStep } = await import('../posted-step.mjs');
  const { KIND_HANDOFF } = await import('../items.mjs');
  const { traceFile } = (await import('node:module')).createRequire(import.meta.url)('../../hooks/lib/wrapper-log.js');
  registerRun({ repo: THE_DECK, pid: process.pid, session: 'sess-own' });
  dismissRun(registerRun({ repo: THE_DECK, pid: process.ppid, session: 'sess-sib' }).id);
  aStateFile(t)({
    ctx: null, session: null, weekly: null,
    decks: {
      'sess-own': { dir: repoKey(THE_DECK), ...anEntry(19, 60000) },
      'sess-sib': { dir: repoKey(THE_DECK), ...anEntry(274, 1000) },
    },
  });

  const count = usageModule.countFor(THE_DECK);
  assert.equal(count.used, 19000, "the owner's entry, though the sibling's is newer and over the mark");
  assert.equal(ctxOf(THE_DECK), 'ctx 7% 19k tok', 'the tab shows that entry');
  assert.equal(usageModule.pastAdvisoryFor(THE_DECK), false, "the chain's mark reads that entry");
  postedStep({ kind: KIND_HANDOFF, id: 'itm_s5', repo: THE_DECK }, {}, Date.parse(count.at));
  const posted = fs.readFileSync(traceFile(), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line))
    .find((row) => row.step === 'posted' && row.item === 'itm_s5');
  assert.equal(posted.tokens, 19000, "and the posted row carries that entry's figure");
});

test("two live runs in one folder: the chain and the posted row read the finishing run's own session (status-line-truth S6)", async (t) => {
  tempDeck(t);
  const { registerRun } = await import('../store.mjs');
  const { postedStep } = await import('../posted-step.mjs');
  const { KIND_HANDOFF } = await import('../items.mjs');
  const { traceFile } = (await import('node:module')).createRequire(import.meta.url)('../../hooks/lib/wrapper-log.js');
  registerRun({ repo: THE_DECK, pid: process.pid, session: 'sess-own' });
  registerRun({ repo: THE_DECK, pid: process.ppid, session: 'sess-sib' });
  aStateFile(t)({
    ctx: null, session: null, weekly: null,
    decks: {
      'sess-own': { dir: repoKey(THE_DECK), ...anEntry(100, 60000) },
      'sess-sib': { dir: repoKey(THE_DECK), ...anEntry(900, 1000) },
    },
  });
  const postedFor = (session, id) => {
    postedStep({ kind: KIND_HANDOFF, id, repo: THE_DECK }, { session }, Date.now());
    return fs.readFileSync(traceFile(), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line))
      .find((row) => row.step === 'posted' && row.item === id).tokens;
  };

  assert.equal(usageModule.pastAdvisoryFor(THE_DECK, 'sess-own'), false, "the owner's chain reads its own 100k, not the newer sibling's");
  assert.equal(usageModule.countFor(THE_DECK, undefined, 'sess-own').used, 100000);
  assert.equal(postedFor('sess-own', 'itm_s6_own'), 100000, "the owner's posted row carries its own count");
  assert.equal(usageModule.pastAdvisoryFor(THE_DECK, 'sess-sib'), true, "the sibling's run reads its own 900k");
  assert.equal(postedFor('sess-sib', 'itm_s6_sib'), 900000);
  assert.equal(usageModule.countFor(THE_DECK).used, 900000, 'with no session known, the folder pick stands: the newest live entry');
});
