/**
 * `pilot deck --scratch --seed-run <run.json>` (audit-f1-f7 S8): a scratch deck that already
 * shows a run, seeded through the deck's own HTTP API, never by writing deck.json. Each test
 * stops what it starts by its pid; nothing here touches 4321 or the user's home (L7).
 */
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

import './no-open.mjs';
import { bearer } from '../../hooks/lib/deck-secret.js';
import { saveFolder, storeGit } from '../../scripts/plan-home.mjs';
import { startScratch, stopScratch } from '../scratch.mjs';
import { packBundle, planEntries } from '../store-bundle.mjs';
import { inTurn } from '../store-takeover.mjs';
import { storeText, textKey } from '../store-text.mjs';

const CLI = fileURLToPath(new URL('../../bin/pilot.mjs', import.meta.url));

const tempDir = (t, prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  return dir;
};

/** A record as `deck_status` writes run.json, its worktree a temp dir that is no git checkout. */
const recordIn = (worktree) => ({
  slug: 'seed-demo',
  feature: 'Seed demo',
  branch: 'feat/seed-demo',
  worktree,
  artefact: 'docs/design/seed-demo/architecture.md',
  slices: [
    { slice: 'S1 One thing', state: 'integrated at 0a79bac8', delivers: ['1'] },
    { slice: 'S2 Another', state: 'planned', after: 'S1 One thing' },
  ],
  updatedAt: '2026-10-10T00:00:00.000Z',
});

async function seeded(t) {
  const record = recordIn(tempDir(t, 'pilot-seed-tree-'));
  const file = path.join(tempDir(t, 'pilot-seed-file-'), 'run.json');
  fs.writeFileSync(file, JSON.stringify(record));
  const deck = await startScratch({ seedRun: file });
  t.after(() => stopScratch(deck.pid));
  return { deck, record };
}

const getJson = async (deck, pathname) => {
  const response = await fetch(`${deck.url}${pathname}`, { headers: bearer(deck.dir), signal: AbortSignal.timeout(2000) });
  assert.equal(response.status, 200);
  return response.json();
};

test('the seeded run is listed', async (t) => {
  const { deck, record } = await seeded(t);
  const { runs } = await getJson(deck, '/api/runs');
  assert.ok(runs.some((run) => run.repo === record.worktree), JSON.stringify(runs));
});

test('the record reads back', async (t) => {
  const { deck, record } = await seeded(t);
  const body = await getJson(deck, `/api/record?repo=${encodeURIComponent(record.worktree)}`);
  assert.equal(body.record.slug, record.slug);
  assert.deepEqual(body.record.slices.map((row) => [row.slice, row.state]), record.slices.map((row) => [row.slice, row.state]));
});

// architect-deeper's run.json as it was committed, its worktrees and one retired word changed, from before findings became objects, with the principles record run.json now carries (fundamentalist-evidence L5).
test('a legacy run.json with string findings and a principles record still seeds', async (t) => {
  const committed = JSON.parse(fs.readFileSync(new URL('../../scripts/test/fixtures/legacy-run.json', import.meta.url), 'utf8'));
  assert.ok(committed.findings.every((line) => typeof line === 'string'));
  const record = { ...committed, worktree: tempDir(t, 'pilot-seed-tree-'), principles: { ran: true, at: '2026-11-30T00:00:00.000Z' } };
  const file = path.join(tempDir(t, 'pilot-seed-legacy-'), 'run.json');
  fs.writeFileSync(file, JSON.stringify(record));
  const deck = await startScratch({ seedRun: file });
  t.after(() => stopScratch(deck.pid));
  const body = await getJson(deck, `/api/record?repo=${encodeURIComponent(record.worktree)}`);
  assert.equal(body.record.slug, 'architect-deeper');
  assert.deepEqual(body.record.slices.map((row) => row.slice), committed.slices.map((row) => row.slice));
});

/** `pilot deck --scratch --seed-run` on `record`, its temp dir its own so a deck it left shows there. */
function seedCli(t, record) {
  const file = path.join(tempDir(t, 'pilot-seed-bad-'), 'run.json');
  fs.writeFileSync(file, JSON.stringify(record));
  const tmp = tempDir(t, 'pilot-seed-tmp-');
  const run = spawnSync(process.execPath, [CLI, 'deck', '--scratch', '--seed-run', file], {
    encoding: 'utf8',
    env: { ...process.env, PILOT_DECK_DIR: tmp, TEMP: tmp, TMP: tmp, TMPDIR: tmp },
    timeout: 20_000,
  });
  return { run, left: fs.readdirSync(tmp) };
}

test('a bad record is refused before the deck starts', (t) => {
  const { run, left } = seedCli(t, { ...recordIn(path.join(os.tmpdir(), 'x')), slug: 'Not A Slug' });
  assert.equal(run.status, 1, run.stdout);
  assert.match(run.stderr, /\bslug\b/);
  assert.equal(run.stdout, '');
  assert.deepEqual(left, []);
});

test('a record the deck refuses leaves no deck running', (t) => {
  const { run, left } = seedCli(t, { ...recordIn(path.join(os.tmpdir(), 'x')), slices: 'not rows' });
  assert.equal(run.status, 1, run.stdout);
  assert.match(run.stderr, /\/api\/tool answered 4\d\d/);
  assert.equal(run.stdout, '');
  assert.deepEqual(left, []);
});

/**
 * `--seed-store <bundle>` (debugging-workflow S3): a store with three items, made by a scratch deck's own API, copied
 * whole into `store` (which outlives that deck), and packed by `packBundle`, the writer `pilot store export` uses, with
 * `withPlan` beside one private plan saved twice, `signed` its first version.
 */
async function exportedStore(t, { withRun = false, withPlan = false } = {}) {
  const source = await startScratch();
  const titles = ['First', 'Second', 'Third'];
  try {
    for (const title of titles) {
      const response = await fetch(`${source.url}/api/tool`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...bearer(source.dir) },
        body: JSON.stringify({ name: 'deck_post', arguments: { kind: 'question', title, body: `${title} body` } }),
        signal: AbortSignal.timeout(5000),
      });
      assert.equal(response.status, 200, await response.text());
    }
    if (withRun) {
      const registered = await fetch(`${source.url}/api/runs`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...bearer(source.dir) },
        body: JSON.stringify({ repo: tempDir(t, 'pilot-seed-repo-'), pid: source.pid }),
        signal: AbortSignal.timeout(5000),
      });
      assert.equal(registered.status, 200, await registered.text());
    }
    const store = tempDir(t, 'pilot-seed-store-');
    // In the store's turn, so the deck's backup process has no temporary file there that goes away during the copy.
    inTurn(source.dir, () => fs.cpSync(source.dir, store, { recursive: true }));
    const signed = withPlan ? planTwice(path.join(store, 'plans', PLANS)) : undefined;
    const file = path.join(tempDir(t, 'pilot-seed-bundle-'), 'store.pilot-store');
    fs.writeFileSync(file, packBundle(store, { plans: planEntries(store) }).bytes);
    return { store, file, titles, signed };
  } finally {
    await stopScratch(source.pid);
  }
}

const PLANS = 'alpha-0123456789ab';
const PLAN = 'signed\r\nas it is\n';

/** The run store `root` with one plan saved as `PLAN` and then changed: the first version. */
function planTwice(root) {
  fs.mkdirSync(path.join(root, 'demo'), { recursive: true });
  const save = (text) => {
    fs.writeFileSync(path.join(root, 'demo', 'architecture.md'), text);
    saveFolder(root, 'demo', 'plan');
    return storeGit(root, 'rev-parse', 'HEAD').trim();
  };
  const first = save(PLAN);
  save('changed later\n');
  return first;
}

test('a seeded scratch deck holds the private plans its bundle carries, the signed version too', async (t) => {
  const { file, signed } = await exportedStore(t, { withPlan: true });
  const deck = await startScratch({ seedStore: file });
  t.after(() => stopScratch(deck.pid));
  const root = path.join(deck.dir, 'plans', PLANS);
  assert.equal(fs.readFileSync(path.join(root, 'demo', 'architecture.md'), 'utf8'), 'changed later\n');
  assert.equal(storeGit(root, 'cat-file', '-s', `${signed}:demo/architecture.md`).trim(), String(PLAN.length));
});

test('a bundle whose plans cannot be opened starts nothing', async (t) => {
  const { file } = await exportedStore(t, { withPlan: true });
  const bytes = rewritten(file, (doc) => {
    doc.entries[`plans/${PLANS}.gitbundle`] = Buffer.from('no bundle').toString('base64');
  });
  const { run, left } = seedStoreCli(t, bytes);
  assert.equal(run.status, 1, run.stdout);
  assert.match(run.stderr, /--seed-store entry: plans\/alpha-0123456789ab\.gitbundle cannot be opened/);
  assert.equal(run.stdout, '');
  assert.deepEqual(left, []);
});

test('a seeded scratch deck serves the bundle\'s items', async (t) => {
  const { file, titles } = await exportedStore(t);
  const deck = await startScratch({ seedStore: file });
  t.after(() => stopScratch(deck.pid));
  const { items } = await getJson(deck, '/api/items');
  assert.deepEqual(items.map((item) => item.title).sort(), [...titles].sort());
});

/** Each path under `dir` that a call on node:fs names while `run` runs. */
async function pathsTouched(dir, run) {
  const touched = [];
  const under = (arg) => (typeof arg === 'string' || arg instanceof URL) && path.resolve(String(arg instanceof URL ? fileURLToPath(arg) : arg)).startsWith(path.resolve(dir));
  const names = Object.keys(fs).filter((name) => typeof fs[name] === 'function' && /^[a-z]/.test(name));
  const original = new Map(names.map((name) => [name, fs[name]]));
  for (const name of names) {
    fs[name] = function watched(...args) {
      if (args.slice(0, 2).some(under)) touched.push(`${name} ${args[0]}`);
      return original.get(name).apply(this, args);
    };
  }
  try {
    return { result: await run(), touched };
  } finally {
    for (const [name, fn] of original) fs[name] = fn;
  }
}

test('the live store is never read or written', async (t) => {
  const { store, file } = await exportedStore(t, { withPlan: true });
  const before = { text: storeText(store), key: textKey(store) };
  // The spy sees a read of the store when there is one.
  assert.notDeepEqual((await pathsTouched(store, () => storeText(store))).touched, []);
  const was = process.env.PILOT_DECK_DIR;
  process.env.PILOT_DECK_DIR = store;
  t.after(() => (was === undefined ? delete process.env.PILOT_DECK_DIR : (process.env.PILOT_DECK_DIR = was)));
  const { result: deck, touched } = await pathsTouched(store, () => startScratch({ seedStore: file }));
  t.after(() => stopScratch(deck.pid));
  assert.notEqual(path.resolve(deck.dir), path.resolve(store));
  assert.deepEqual(touched, []);
  assert.ok(fs.existsSync(path.join(deck.dir, 'deck.json')));
  assert.deepEqual({ text: storeText(store), key: textKey(store) }, before);
});

/** `pilot deck --scratch --seed-store` on the bundle `bytes`, its temp dir its own so a deck it left shows there. */
function seedStoreCli(t, bytes) {
  const file = path.join(tempDir(t, 'pilot-seed-badstore-'), 'store.pilot-store');
  fs.writeFileSync(file, bytes);
  const tmp = tempDir(t, 'pilot-seed-tmp-');
  const run = spawnSync(process.execPath, [CLI, 'deck', '--scratch', '--seed-store', file], {
    encoding: 'utf8',
    env: { ...process.env, PILOT_DECK_DIR: tmp, TEMP: tmp, TMP: tmp, TMPDIR: tmp },
    timeout: 20_000,
    windowsHide: true,
  });
  return { run, left: fs.readdirSync(tmp) };
}

test('a corrupt bundle starts nothing', (t) => {
  const { run, left } = seedStoreCli(t, Buffer.from('not a gzipped bundle'));
  assert.equal(run.status, 1, run.stdout);
  assert.match(run.stderr, /\bgzip:/);
  assert.equal(run.stdout, '');
  assert.deepEqual(left, []);
});

/** The bundle at `file` with `edit` applied to its opened document and every entry hashed again, as a hostile one would be. */
function rewritten(file, edit) {
  const doc = JSON.parse(zlib.gunzipSync(fs.readFileSync(file)).toString('utf8'));
  edit(doc);
  for (const [name, text] of Object.entries(doc.entries)) doc.manifest.entries[name] = crypto.createHash('sha256').update(text, 'utf8').digest('hex');
  return zlib.gzipSync(JSON.stringify(doc));
}

// `deck.json` from before the machine split may still name a run's pid, and the deck reads it (store-codec fromStored).
test("a bundle naming a live pid gives the scratch deck no live run, so it never reaps the user's waits", async (t) => {
  const { file } = await exportedStore(t, { withRun: true });
  const bytes = rewritten(file, (doc) => {
    const deck = JSON.parse(doc.entries['deck.json']);
    assert.equal(deck.runs.length, 1);
    deck.runs =deck.runs.map((run) => ({ ...run, pid: process.pid, session: 'planted', lastSeenAt: new Date().toISOString() }));
    doc.entries['deck.json'] = JSON.stringify(deck);
  });
  const planted = path.join(tempDir(t, 'pilot-seed-planted-'), 'store.pilot-store');
  fs.writeFileSync(planted, bytes);
  const deck = await startScratch({ seedStore: planted });
  t.after(() => stopScratch(deck.pid));
  const { runs } = await getJson(deck, '/api/runs?live=1');
  assert.equal(runs.length, 0, JSON.stringify(runs));
});

test('a bundle with a path-escaping entry starts nothing', async (t) => {
  const { file } = await exportedStore(t);
  const bytes = rewritten(file, (doc) => {
    doc.entries['../escaped.json'] = '{}';
  });
  const { run, left } = seedStoreCli(t, bytes);
  assert.equal(run.status, 1, run.stdout);
  assert.match(run.stderr, /\bentry: "\.\.\/escaped\.json" is not one a bundle may carry/);
  assert.equal(run.stdout, '');
  assert.deepEqual(left, []);
});
