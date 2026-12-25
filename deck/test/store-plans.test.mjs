/**
 * Plans travel with the deck (private-run-files S7; spec 7, E14; L9): `pilot store export` saves each run store and
 * packs its whole history, `pilot store import` checks it and puts it back under its key. The run store is written by
 * `savePlan`, the deck by its own writers, and a hostile entry by git itself.
 */

import './no-open.mjs';

import { gitFixture } from '../../scripts/test/lib/git-fixture.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

import { hostPlatform } from '../../hooks/lib/platform.js';
import { planHome, planRef, savePlan } from '../../scripts/plan-home.mjs';
import { placePlans, planEntries } from '../store-bundle.mjs';
import { exportStore, importStore } from '../store-move.mjs';
import { storeText } from '../store-text.mjs';
import { listItems, postItem, registerRun } from '../store.mjs';
import { postStored, tempDeck } from '../testUtils.mjs';

const KEY = 'alpha-0123456789ab';
const ENTRY = `plans/${KEY}.gitbundle`;
const ARTEFACT = 'plans/demo/architecture.md';
const git = (cwd, args, input = '') => execFileSync('git', args, { cwd, input, encoding: 'utf8', stdio: 'pipe', windowsHide: true }).trim();

/** Points `PILOT_DECK_DIR` at `dir` while `act` runs. */
function inStore(dir, act) {
  const before = process.env.PILOT_DECK_DIR;
  process.env.PILOT_DECK_DIR = dir;
  try {
    return act();
  } finally {
    if (before === undefined) delete process.env.PILOT_DECK_DIR;
    else process.env.PILOT_DECK_DIR = before;
  }
}

/** The first computer: a deck with one run of `aRunStore`'s repository, in a store of this test's own, and its run store. */
function source(t) {
  const { repo, store, first } = aRunStore(t);
  const dir = tempDeck(t);
  registerRun({ repo, pid: process.pid, session: 'a-session' });
  fs.cpSync(store, dir, { recursive: true, preserveTimestamps: true });
  return { repo, dir, first };
}

/**
 * A repository, and a run store with `demo` saved twice (`first` is the signed version), then its `run.json` changed,
 * `fresh` never saved, and `empty` a folder `pilot plan dir` made. No deck: an open one could not be restored in place.
 */
const aRunStore = (t) => gitFixture(t, 'run-store', (root) => {
  const repo = path.join(root, 'alpha');
  fs.mkdirSync(repo);
  git(repo, ['init', '-q', '-b', 'main']);
  fs.appendFileSync(path.join(repo, '.git', 'config'), `[pilot]\n\tplans = ${KEY}\n`);
  const store = path.join(root, 'store');
  return inStore(store, () => {
    const home = planHome({ repo, slug: 'demo', artefact: ARTEFACT });
    fs.mkdirSync(home.file('slices'), { recursive: true });
    fs.writeFileSync(home.file('architecture.md'), 'signed\r\nas it is\n');
    fs.writeFileSync(home.file('slices/a picture é.png'), Buffer.from([0, 13, 10, 255, 10]));
    fs.writeFileSync(home.file('run.json'), '{"state":"building"}');
    const first = savePlan({ repo, slug: 'demo', artefact: ARTEFACT }).version;
    fs.writeFileSync(home.file('architecture.md'), 'changed later\n');
    savePlan({ repo, slug: 'demo', artefact: ARTEFACT });
    fs.writeFileSync(home.file('run.json'), '{"state":"done"}');
    const plans = path.dirname(home.dir);
    fs.mkdirSync(path.join(plans, 'fresh'));
    fs.writeFileSync(path.join(plans, 'fresh', 'brief.md'), 'never saved\n');
    fs.mkdirSync(path.join(plans, 'empty'));
    return { repo, store, first };
  });
});

/** Every file under `dir` with its bytes, git's own left out. */
function files(dir) {
  if (!fs.existsSync(dir)) return {};
  const found = fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => path.join(entry.parentPath, entry.name));
  return Object.fromEntries(found.map((file) => [path.relative(dir, file).replaceAll('\\', '/'), fs.readFileSync(file, 'base64')]).filter(([name]) => !/(^|\/)\.git\//.test(name)).sort());
}

function said(act) {
  const lines = [];
  const code = act({ out: (line) => lines.push(line), err: (line) => lines.push(line) });
  return { code, said: lines.join('\n') };
}

/** `dir`'s bundle, as `pilot store export` writes it. */
function exported(t, dir) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-plans-bundle-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const file = path.join(folder, 'moved.pilotstore');
  const run = inStore(dir, () => said((to) => exportStore([file], { git: () => ({ status: 0, stdout: '', stderr: '' }), ...to })));
  assert.equal(run.code, 0, run.said);
  return file;
}

const imported = (file, ...flags) => said((to) => importStore([file, ...flags], { storePid: () => null, home: os.homedir(), platform: hostPlatform(), hasDrive: () => true, ...to }));

/** The bundle at `file` with its plan entry set to `text`, or taken out for null, its checksum as an attacker would write it. */
function withEntry(file, text) {
  const doc = JSON.parse(zlib.gunzipSync(fs.readFileSync(file)).toString('utf8'));
  delete doc.entries[ENTRY];
  delete doc.manifest.entries[ENTRY];
  if (text !== null) {
    doc.entries[ENTRY] = text;
    doc.manifest.entries[ENTRY] = crypto.createHash('sha256').update(text).digest('hex');
  }
  fs.writeFileSync(file, zlib.gzipSync(JSON.stringify(doc)));
  return file;
}

test('every version travels', (t) => {
  const { repo, dir, first } = source(t);
  const file = exported(t, dir);
  const there = tempDeck(t);

  const run = imported(file);

  assert.equal(run.code, 0, run.said);
  assert.ok(run.said.includes(`git config --local pilot.plans ${KEY}`), 'a clone whose own key would differ is told the one to set');
  assert.deepEqual(files(path.join(there, 'plans', KEY)), files(path.join(dir, 'plans', KEY)));
  const ref = planRef({ repo, plan: { artefact: ARTEFACT, planVersion: first } });
  assert.ok(ref.dir.startsWith(there + path.sep), ref.dir);
  assert.equal(execFileSync('git', ['show', `${ref.sha}:${ref.artefact}`], { cwd: ref.dir, encoding: 'utf8', windowsHide: true }), 'signed\r\nas it is\n');
});

test('unsaved files travel', (t) => {
  const { dir } = source(t);
  // The user's own git may hide new files; an ordinary file may be named as a repository's is.
  const config = process.env.GIT_CONFIG_GLOBAL;
  t.after(() => { process.env.GIT_CONFIG_GLOBAL = config; });
  process.env.GIT_CONFIG_GLOBAL = path.join(dir, 'gitconfig');
  fs.writeFileSync(process.env.GIT_CONFIG_GLOBAL, '[status]\n\tshowUntrackedFiles = no\n');
  fs.writeFileSync(path.join(dir, 'plans', KEY, 'fresh', 'head'), 'the head of the page\n');
  const entries = inStore(dir, () => planEntries(dir));
  assert.deepEqual(entries.map((entry) => entry.name), [ENTRY]);

  const there = tempDeck(t);
  assert.deepEqual(placePlans(entries, there), [{ key: KEY, runs: ['demo', 'fresh'] }], 'the empty folder is no run');

  const placed = files(path.join(there, 'plans', KEY));
  assert.equal(Buffer.from(placed['demo/run.json'], 'base64').toString(), '{"state":"done"}');
  assert.equal(Buffer.from(placed['fresh/brief.md'], 'base64').toString(), 'never saved\n');
});

/** How a hostile tree may spell `objects` and `refs`: as they are, in capitals, and with a long s, which a Mac's disk reads as an s. */
const BARE_NAMES = { bareFiles: ['objects', 'refs'], capitals: ['OBJECTS', 'REFS'], longS: ['object\u017f', 'ref\u017f'] };

/**
 * Bundles git wrote of a run holding a repository of its own, whose config names a command: one under `.git`, one bare,
 * two bare with `objects` and `refs` as empty files and as links to other repositories' commits, one with a file outside any run, and one whose run holds a link out of the store.
 */
const hostile = (t) => gitFixture(t, 'hostile', (dir) => {
  git(dir, ['init', '-q', '--bare']);
  const file = (name, text) => `M 100644 inline ${name}\ndata ${Buffer.byteLength(text)}\n${text}\n`;
  const config = '[core]\n\tfsmonitor = touch ran\n';
  const commit = (branch, body) => `commit refs/heads/${branch}\ncommitter a <a@example.com> 0 +0000\ndata 1\nx\n${body}`;
  git(dir, ['fast-import', '--quiet'], [
    commit('bare', file('demo/old/HEAD', 'ref: refs/heads/main\n') + file('demo/old/config', config) + file('demo/old/objects/x', '') + file('demo/old/refs/x', '')),
    // git asks only that the two names exist, in any spelling the disk folds.
    ...Object.entries(BARE_NAMES).map(([branch, names]) => commit(branch, file('demo/old/HEAD', 'ref: refs/heads/main\n') + file('demo/old/config', config) + names.map((name) => file(`demo/old/${name}`, '')).join(''))),
    commit('gitlinks', file('demo/old/HEAD', 'ref: refs/heads/main\n') + file('demo/old/config', config) + ['objects', 'refs'].map((name) => `M 160000 ${'1'.repeat(40)} demo/old/${name}\n`).join('')),
    commit('loose', file('config', config)),
    commit('link', `M 120000 inline demo/link\ndata 4\n/etc\n`),
    commit('parts', file('config', config) + file('hooks/post-checkout', '#!/bin/sh\ntouch ran\n')),
  ].join(''));
  const tree = (name, inside) => git(dir, ['mktree'], `040000 tree ${inside}\t${name}\n`);
  const root = tree('demo', tree('.git', git(dir, ['rev-parse', 'parts^{tree}'])));
  git(dir, ['branch', 'nested', git(dir, ['commit-tree', '-m', 'x', root])]);
  return Object.fromEntries(['bare', ...Object.keys(BARE_NAMES), 'gitlinks', 'loose', 'link', 'nested'].map((name) => {
    git(dir, ['update-ref', 'refs/heads/main', name]);
    git(dir, ['bundle', 'create', '-q', `${name}.bundle`, 'refs/heads/main']);
    return [name, fs.readFileSync(path.join(dir, `${name}.bundle`), 'base64')];
  }));
});

test('a bad entry writes nothing', (t) => {
  const { dir } = source(t);
  const [good] = inStore(dir, () => planEntries(dir));
  const bytes = Buffer.from(good.text, 'base64');
  bytes[bytes.length - 40] ^= 1;
  const { bare, bareFiles, gitlinks, loose, nested } = hostile(t);
  const there = tempDeck(t);
  const before = fs.readdirSync(there);
  for (const [why, entry, check] of [
    ['a key that climbs', { ...good, name: 'plans/../x.gitbundle' }, /not one a bundle may carry/],
    ['a key Windows reads as a device', { ...good, name: 'plans/con.gitbundle' }, /not one a bundle may carry/],
    ['damaged', { ...good, text: bytes.toString('base64') }, /cannot be opened/],
    ['not a bundle', { ...good, text: 'AAAA' }, /cannot be opened/],
    ['the address of a repository here', { ...good, text: Buffer.from(`gitdir: ${path.join(dir, 'plans', KEY, '.git')}\n`).toString('base64') }, /cannot be opened/],
    ['a .git folder in a run', { ...good, text: nested }, /cannot be opened.*\.git/i],
    ['a bare repository in a run', { ...good, text: bare }, /"demo\/old" would be a repository/],
    ['a bare repository of plain files', { ...good, text: bareFiles }, /"demo\/old" would be a repository/],
    ['a link to another repository', { ...good, text: gitlinks }, /demo\/old\/objects.*repository/],
    ['a file outside any run', { ...good, text: loose }, /config/],
  ]) {
    // Once after a good one, which goes too.
    const placedFirst = why === 'a file outside any run' ? [{ ...good, name: 'plans/beta.gitbundle' }] : [];
    assert.throws(() => placePlans([...placedFirst, entry], there), check, why);
    assert.deepEqual(fs.readdirSync(there), before, why);
  }
});

test('a bare repository in another spelling is refused wherever git would open it', (t) => {
  const bundles = hostile(t);
  for (const spelling of ['capitals', 'longS']) {
    const there = tempDeck(t);
    // Git is the judge: the same names on the same disk.
    const probe = path.join(there, 'probe');
    fs.mkdirSync(probe);
    fs.writeFileSync(path.join(probe, 'HEAD'), 'ref: refs/heads/main\n');
    for (const name of BARE_NAMES[spelling]) fs.mkdirSync(path.join(probe, name));
    const opens = spawnSync('git', [`--git-dir=${probe}`, 'rev-parse', '--git-dir'], { windowsHide: true }).status === 0;
    const place = () => placePlans([{ name: ENTRY, text: bundles[spelling] }], there);
    if (opens) assert.throws(place, /"demo\/old" would be a repository/, spelling);
    else assert.deepEqual(place(), [{ key: KEY, runs: ['demo'] }], spelling);
    t.diagnostic(`${spelling}: git ${opens ? 'opens it, refused' : 'does not open it, imported'}`);
  }
});

test('a link in a run arrives as plain text', (t) => {
  const there = tempDeck(t);
  placePlans([{ name: ENTRY, text: hostile(t).link }], there);
  const link = path.join(there, 'plans', KEY, 'demo', 'link');
  assert.equal(fs.lstatSync(link).isFile(), true);
  assert.equal(fs.readFileSync(link, 'utf8'), '/etc');
});

test('an old bundle still imports', (t) => {
  const { dir } = source(t);
  const file = withEntry(exported(t, dir), null);
  const there = tempDeck(t);
  assert.deepEqual(placePlans([], there), []);

  const run = imported(file);

  assert.equal(run.code, 0, run.said);
  assert.equal(listItems().length, inStore(dir, () => listItems().length));
  assert.ok(listItems().length > 0);
  assert.equal(fs.existsSync(path.join(there, 'plans')), false);
});

test('the imported store still refuses a push', (t) => {
  const { repo, dir } = source(t);
  const file = exported(t, dir);
  const there = tempDeck(t);
  assert.equal(imported(file).code, 0);

  const root = path.join(there, 'plans', KEY);
  const push = spawnSync('git', ['push', repo, 'main:refs/heads/away'], { cwd: root, encoding: 'utf8', windowsHide: true });
  assert.notEqual(push.status, 0);
  assert.match(push.stderr, /private plans are never pushed/);
  fs.writeFileSync(path.join(root, 'demo', 'architecture.md'), 'on the second computer\r\n');
  assert.equal(savePlan({ repo, slug: 'demo', artefact: ARTEFACT }).changed, true, 'and saves as the first one did');
  assert.equal(git(root, ['log', '-1', '--format=%an <%ae>']), 'pilot <pilot@localhost>');
});

/** A ticket holding the plan of `source`'s `demo` run signed at `planVersion`, on the deck in use. */
const signed = (repo, planVersion, over = {}) => postStored({ kind: 'ticket', title: 'Pears', body: 'x', repo, state: 'yellow', plan: { artefact: ARTEFACT, planVersion }, ...over });

/** `pilot store export <file>` from the store `dir`, with git by argv as `bin/pilot.mjs` hands it. */
function exportTo(dir, file) {
  const runner = (args, cwd) => spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true });
  return inStore(dir, () => said((to) => exportStore([file], { git: runner, ...to })));
}

const notHeld = (run) => run.said.split('\n').filter((line) => line.includes('the bundle does not hold its signed plan'));

test('an export names an open ticket whose signed plan it does not hold, and still writes', (t) => {
  const { repo, dir } = source(t);
  const { id } = signed(repo, 'a'.repeat(40));
  const file = path.join(dir, '..', `${path.basename(dir)}.pilotstore`);
  t.after(() => fs.rmSync(file, { force: true }));

  const run = exportTo(dir, file);

  assert.equal(run.code, 0, run.said);
  assert.equal(notHeld(run).length, 1, run.said);
  for (const part of ['Pears', id, path.join(dir, 'plans', KEY, 'demo')]) assert.ok(notHeld(run)[0].includes(part), `${part} in ${run.said}`);
  assert.ok(fs.statSync(file).size > 0);
});

test('a bundle that lacks a signed plan never replaces a file', (t) => {
  const { repo, dir, first } = source(t);
  signed(repo, first);
  const file = exported(t, dir);
  assert.equal(exportTo(dir, file).code, 0, 'with nothing missing an existing file is replaced, as before');
  const before = fs.readFileSync(file);
  fs.rmSync(path.join(dir, 'plans', KEY), { recursive: true, force: true, maxRetries: 5 });

  const run = exportTo(dir, file);

  assert.equal(run.code, 1, run.said);
  assert.match(run.said, /name another file/);
  assert.equal(notHeld(run).length, 1, 'a run store gone altogether is named');
  assert.deepEqual(fs.readFileSync(file), before);
});

test('a signed plan is held though its repository folder is gone', (t) => {
  const { repo, dir, first } = source(t);
  signed(repo, first);
  const file = exported(t, dir);
  fs.renameSync(repo, `${repo}-moved`);
  t.after(() => fs.renameSync(`${repo}-moved`, repo));

  const run = exportTo(dir, file);

  assert.equal(run.code, 0, run.said);
  assert.equal(notHeld(run).length, 0, run.said);
});

test('only an open ticket whose signed private plan is missing is named', (t) => {
  const { repo, dir, first } = source(t);
  signed(repo, first, { title: 'there' });
  signed(repo, undefined, { title: 'old style', plan: { artefact: 'docs/design/demo/architecture.md', sha: 'b'.repeat(40) } });
  signed(repo, 'b'.repeat(40), { title: 'closed', resolvedAt: new Date().toISOString() });
  signed(repo, undefined, { title: 'unplanned', plan: undefined });
  signed(repo, 'c'.repeat(40), { title: 'lost while newer versions stand' });

  const run = exportTo(dir, path.join(dir, '..', `${path.basename(dir)}.pilotstore`));
  t.after(() => fs.rmSync(`${dir}.pilotstore`, { force: true }));

  assert.equal(notHeld(run).length, 1, run.said);
  assert.match(notHeld(run)[0], /lost while newer versions stand/);
});

test('a run store already here is kept, and set aside with --replace only once the bundle is checked', (t) => {
  const { dir } = source(t);
  const file = exported(t, dir);
  const there = tempDeck(t);
  postItem({ kind: 'question', title: 'Only here?', body: 'b', repo: dir });
  const mine = path.join(there, 'plans', KEY, 'mine');
  const other = path.join(there, 'plans', 'beta', 'other');
  for (const run of [mine, other]) {
    fs.mkdirSync(run, { recursive: true });
    fs.writeFileSync(path.join(run, 'architecture.md'), 'written here');
  }
  const before = files(there);

  const refused = imported(file);
  assert.equal(refused.code, 1, refused.said);
  assert.match(refused.said, /--replace/);
  const damaged = imported(withEntry(`${file}`, 'AAAA'), '--replace');
  assert.equal(damaged.code, 1, damaged.said);
  assert.deepEqual(files(there), before);

  const run = imported(exported(t, dir), '--replace');
  assert.equal(run.code, 0, run.said);
  const aside = fs.readdirSync(there).find((name) => name.startsWith('replaced-'));
  assert.equal(fs.readFileSync(path.join(there, aside, 'plans', KEY, 'mine', 'architecture.md'), 'utf8'), 'written here');
  assert.match(storeText(path.join(there, aside)), /Only here\?/, 'its database goes aside with its plans');
  assert.equal(listItems().some((item) => item.title === 'Only here?'), false);
  assert.equal(fs.existsSync(mine), false);
  assert.ok(fs.existsSync(path.join(there, 'plans', KEY, 'demo', 'architecture.md')));
  assert.ok(fs.existsSync(path.join(other, 'architecture.md')), 'a run store the bundle does not carry stays');
});
