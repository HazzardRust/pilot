/**
 * The bundle (portable-store L4, A5): one gzipped JSON document `{ manifest, entries }` holding the portable part of
 * a store directory. Entry names are held to an allowlist, never a denylist, so `machine.json`, `deck.secret`,
 * `deck.pid`, version backups, `deck-open.html` and anything added to the store dir later stay on this machine.
 * Pure over the files it reads; writes nothing. The run stores travel too (private-run-files L9), each as one git
 * bundle: `planEntries` saves and packs them, `placePlans` checks and unpacks them.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

import { firstLine, git } from '../scripts/pilot-branch.mjs';
import { savePlan, settle } from '../scripts/plan-home.mjs';
import { isSlug } from './runs.mjs';
import { eachStructuredPath, toStored } from './store-codec.mjs';
import { isDeck } from './store-recovery.mjs';
import { storeText } from './store-text.mjs';

const BUNDLE_FORMAT = 1;
const BUNDLE_STORE_VERSION = 4;

/** The portable part (L4): every name a bundle may carry without `--logs`, with `/` separators. */
const ENTRY_NAMES = Object.freeze([
  /^deck\.json$/,
  /^deck\.archive-\d{4}-\d{2}\.json$/,
  /^audits\/[A-Za-z0-9_-][A-Za-z0-9._-]*\/record\.json$/,
  /^rune-deck\.json$/,
  /^plans\/[a-z0-9][a-z0-9-]{0,80}\.gitbundle$/,
]);

/** The log names `--logs` adds (L4). */
const LOG_NAMES = Object.freeze([/^deck\.log$/, /^classifier\.log$/, /^usage\.jsonl$/, /^memory\.jsonl$/]);

const MONTH = ENTRY_NAMES[1];
/** A folder name Windows reads as a device or trims, so two entries could meet in one file there. */
const UNSAFE_DIR = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\.|$)|\.$/i;

/** Whether `name` is one a bundle may carry (L4); `logs` admits the log names too. */
const allowedEntry = (name, { logs = false } = {}) =>
  [...ENTRY_NAMES, ...(logs ? LOG_NAMES : [])].some((pattern) => pattern.test(name)) && !(name.includes('/') && UNSAFE_DIR.test(name.split('/')[1]));

/** The key of the run store the bundle entry `name` carries, or null when it is no plan entry a bundle may carry. */
const planKey = (name) => (name.startsWith('plans/') && allowedEntry(name) ? name.slice('plans/'.length, -'.gitbundle'.length) : null);

/** Where the run store the entry `name` carries sits in a store directory. */
export const planFolder = (name) => `plans/${planKey(name)}`;

const sha256 = (text) => crypto.createHash('sha256').update(text, 'utf8').digest('hex');

/** A regular file's text, or null for anything else (a link, a directory): a link could carry a file from outside. */
function fileText(file) {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  return stat?.isFile() ? fs.readFileSync(file, 'utf8') : null;
}

/** The portable files `dir` holds, logs included: what an import would set aside (L5). */
export const storeEntries = (dir) =>
  candidateNames(dir).filter((name) => allowedEntry(name, { logs: true }) && fs.lstatSync(path.join(dir, ...name.split('/')), { throwIfNoEntry: false })?.isFile());

/** Every candidate name in `dir`: its own files, and `audits/<name>/record.json` under each audit directory. */
function candidateNames(dir) {
  const own = fs.readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => entry.name);
  const audits = path.join(dir, 'audits');
  const auditDirs = fs.lstatSync(audits, { throwIfNoEntry: false })?.isDirectory()
    ? fs.readdirSync(audits, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => `audits/${entry.name}/record.json`)
    : [];
  return [...own, ...auditDirs];
}

/**
 * The bundle of the store in `dir` (spec 4, 12): `bytes`, the gzipped `{ manifest, entries }`, and its `manifest`.
 * `deck.json` must be a version 4 store, since only that holds stored paths; it travels with no machine state, even
 * one a hand put back from before the split (spec 2), through the codec's own split. `plans` is what `planEntries` returned. Throws, writing nothing, on a
 * missing or older store.
 */
export function packBundle(dir, { logs = false, host = os.hostname(), now = new Date(), auditNames = new Map(), plans = [] } = {}) {
  const entries = Object.fromEntries(plans.map(({ name, text }) => [name, text]));
  const names = candidateNames(dir).sort();
  for (const name of names) {
    if (!allowedEntry(name, { logs })) continue;
    const text = name === 'deck.json' ? storeText(dir) : fileText(path.join(dir, ...name.split('/')));
    if (text === null) continue;
    // An audit folder an older deck named by its absolute path travels under the name every machine computes (QA J1),
    // unless that name is already here, which is then the one read (audit.mjs `renameLegacyDir`).
    const [, folder] = /^audits\/([^/]+)\/record\.json$/.exec(name) ?? [];
    const renamed = folder && auditNames.get(folder);
    const target = renamed && `audits/${renamed}/record.json`;
    entries[target && !names.includes(target) && entries[target] === undefined ? target : name] = text;
  }
  if (entries['deck.json'] === undefined) throw new Error(`${path.join(dir, 'deck.json')} is ${names.includes('deck.json') ? 'unreadable' : 'missing'}; there is no store to export`);
  const deck = JSON.parse(entries['deck.json']);
  if (deck?.version !== BUNDLE_STORE_VERSION) {
    throw new Error(`${path.join(dir, 'deck.json')} is version ${deck?.version}; start the deck once to upgrade it to ${BUNDLE_STORE_VERSION}, then export`);
  }
  const { stored } = toStored(deck, {});
  entries['deck.json'] = `${JSON.stringify(stored, null, 2)}\n`;

  const months = Object.keys(entries).filter((name) => MONTH.test(name));
  const manifest = {
    format: BUNDLE_FORMAT,
    storeVersion: BUNDLE_STORE_VERSION,
    host,
    exportedAt: now.toISOString(),
    counts: { items: stored.items.length, records: Array.isArray(stored.records) ? stored.records.length : 0, archives: months.length },
    entries: Object.fromEntries(Object.entries(entries).map(([name, text]) => [name, sha256(text)])),
  };
  return { bytes: zlib.gzipSync(JSON.stringify({ manifest, entries })), manifest, rootless: rootlessPaths(entries) };
}

const isAbsoluteAnywhere = (value) => path.win32.isAbsolute(value) || path.posix.isAbsolute(value);

/**
 * `<entry> <field> <value>` for each structured path of `deck.json` and each month archive that sits under no root
 * (a UNC share, a posix path on win32): kept absolute here, so an import elsewhere refuses the bundle (QA B1, L5).
 */
function rootlessPaths(entries) {
  const found = [];
  for (const name of Object.keys(entries).filter((entry) => entry === 'deck.json' || MONTH.test(entry))) {
    eachStructuredPath(parsedEntry(name, entries[name]), (value, field) => {
      if (!value.startsWith('@') && isAbsoluteAnywhere(value)) found.push(`${name} ${field} ${JSON.stringify(value)}`);
    });
  }
  return found;
}

/**
 * The most a bundle may weigh or open to (portable-store L4): far above a real store (its deck.json is about
 * 6 MB), far below a string's limit. `pilot store import` and a `--seed-store` scratch deck both hold to it.
 */
export const MAX_BUNDLE_BYTES = 256 * 1024 * 1024;

/** A root's name as the deck writes one and `--root` takes one. */
export const ROOT_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const STORED_PATH = /^@([^/\\]*)\/(.*)$/s;

const isMap = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const climbs = (rel) => rel.split(/[\\/]/).includes('..');

/** `text` parsed as JSON, or a throw naming the entry. */
function parsedEntry(name, text) {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`entry ${name} is not JSON (${error.message})`);
  }
}

/**
 * The root names `doc`'s structured paths use, each path checked first (L5): a stored path names a root and never
 * climbs with `..`; anything else is neither absolute in either flavour (a drive, a UNC share, `/`) nor climbs, so
 * it reads back as the relative text the source held (A8). Throws naming the field and the value.
 */
function checkedRoots(name, doc, roots) {
  eachStructuredPath(doc, (value, field) => {
    const where = `${name} ${field} ${JSON.stringify(value)}`;
    // As a map key the codec assigns it, which would set the decoded map's prototype rather than add an entry.
    if (value === '__proto__') throw new Error(`stored path: ${where} is not a path`);
    const stored = STORED_PATH.exec(value);
    if (stored) {
      if (!ROOT_NAME.test(stored[1])) throw new Error(`stored path: ${where} names no root a deck writes`);
      if (climbs(stored[2])) throw new Error(`stored path: ${where} climbs out of its root`);
      roots.add(stored[1]);
    } else if (value.startsWith('@')) {
      throw new Error(`stored path: ${where} names no root a deck writes`);
    } else if (isAbsoluteAnywhere(value)) {
      throw new Error(`absolute path: ${where} is under no root, so it cannot be placed on this machine; the exporting deck listed it as one that will not import elsewhere`);
    } else if (climbs(value)) {
      throw new Error(`stored path: ${where} climbs out of its root`);
    }
  });
  return roots;
}

/**
 * The bundle in `bytes` opened and checked, writing nothing (spec 5; L4, L5): the gunzipped size within `maxBytes`, the
 * format, store version 4, every entry name on the allowlist (logs included), every sha256 matching, `deck.json` a deck,
 * and every structured path of `deck.json` and each month archive stored under a root with no `..` and none absolute.
 * Returns the `manifest` as written, the `entries` as bytes, the `plans` apart from them as `placePlans` takes them, and
 * the `roots` the structured paths use, which an import must map. Throws naming the check that failed.
 */
export function unpackBundle(bytes, { maxBytes }) {
  if (bytes.length > maxBytes) throw new Error(`size: the bundle is ${bytes.length} bytes, over the bound of ${maxBytes}`);
  let doc;
  try {
    doc = JSON.parse(zlib.gunzipSync(bytes, { maxOutputLength: maxBytes }).toString('utf8'));
  } catch (error) {
    if (error.code === 'ERR_BUFFER_TOO_LARGE') throw new Error(`size: the bundle opens to more than the bound of ${maxBytes} bytes`);
    throw new Error(`gzip: not a gzipped bundle (${error.message})`);
  }
  const { manifest, entries } = isMap(doc) ? doc : {};
  if (!isMap(manifest) || !isMap(entries) || !isMap(manifest.entries)) throw new Error('format: not a bundle (no manifest and entries)');
  if (manifest.format !== BUNDLE_FORMAT) throw new Error(`format: bundle format ${JSON.stringify(manifest.format)}, not ${BUNDLE_FORMAT}`);
  const version = (v) => {
    if (Number.isInteger(v) && v > BUNDLE_STORE_VERSION) throw new Error(`version: store version ${v} is newer than this plugin reads (${BUNDLE_STORE_VERSION}); upgrade the plugin first`);
    if (v !== BUNDLE_STORE_VERSION) throw new Error(`version: store version ${JSON.stringify(v)}, not ${BUNDLE_STORE_VERSION}`);
  };
  version(manifest.storeVersion);

  const names = Object.keys(entries).sort();
  const hashed = Object.keys(manifest.entries).sort();
  if (new Set(names.map((name) => name.toLowerCase())).size !== names.length) throw new Error('entry: two entry names differ only by case, and would meet in one file where case folds');
  for (const name of names) {
    if (!allowedEntry(name, { logs: true })) throw new Error(`entry: ${JSON.stringify(name)} is not one a bundle may carry`);
    if (typeof entries[name] !== 'string') throw new Error(`entry: ${name} is not text`);
  }
  if (names.join('\n') !== hashed.join('\n')) throw new Error('sha256: the manifest does not hash exactly the entries the bundle carries');
  for (const name of names) {
    if (sha256(entries[name]) !== manifest.entries[name]) throw new Error(`sha256: ${name} does not match its manifest checksum`);
  }

  if (entries['deck.json'] === undefined) throw new Error('entry: the bundle carries no deck.json');
  const deck = parsedEntry('deck.json', entries['deck.json']);
  if (!isDeck(deck)) throw new Error('entry: deck.json is not a deck');
  version(deck.version);
  const roots = checkedRoots('deck.json', deck, new Set());
  for (const name of names) {
    if (name === 'deck.json' || !/\.json$/.test(name)) continue;
    const value = parsedEntry(name, entries[name]);
    if (MONTH.test(name)) checkedRoots(name, value, roots);
  }
  const files = names.filter((name) => planKey(name) === null);
  const plans = names.filter((name) => planKey(name) !== null).map((name) => ({ name, text: entries[name] }));
  return { manifest, entries: new Map(files.map((name) => [name, Buffer.from(entries[name], 'utf8')])), plans, roots: [...roots].sort() };
}

const MAIN = 'refs/heads/main';

/** git in the run store at `root`, named outright, so a damaged one fails rather than git finding a repository above it. */
const gitIn = (root, ...args) => git(root, `--git-dir=${path.join(root, '.git')}`, `--work-tree=${root}`, ...args);

/** What `act` returns, given a file of its own outside any store that is gone afterwards. */
function withTempFile(act) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-plans-'));
  try {
    return act(path.join(dir, 'plans.gitbundle'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}

const holdsFile = (dir) => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).some((entry) => entry.isFile());

/** The runs of the run store at `root` with files no version holds. A folder with no file is none: `savePlan` refuses it. */
function unsavedRuns(root) {
  const runs = fs.readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory() && isSlug(entry.name) && holdsFile(path.join(root, entry.name))).map((entry) => entry.name);
  if (!fs.existsSync(path.join(root, '.git', 'HEAD'))) return runs;
  // The branch line comes first, so trimming the output takes nothing off a path's own line.
  const changed = new Set(gitIn(root, 'status', '--porcelain', '--branch', '--untracked-files=normal', '--ignored', '--no-renames', '-z').split('\0').slice(1).map((line) => line.slice(3).split('/')[0]));
  return runs.filter((run) => changed.has(run));
}

/**
 * One bundle entry per run store in the store directory `dir`, which must be the one in use: its whole history as a git
 * bundle, base64. Files no version holds yet are saved first, or they would be left behind. Throws where a save does.
 */
export function planEntries(dir) {
  const plans = path.join(dir, 'plans');
  if (!fs.existsSync(plans)) return [];
  const entries = [];
  for (const entry of fs.readdirSync(plans, { withFileTypes: true })) {
    const name = `plans/${entry.name}.gitbundle`;
    if (!entry.isDirectory() || planKey(name) === null) continue;
    const root = path.join(plans, entry.name);
    const unsaved = unsavedRuns(root);
    if (unsaved.length > 0) {
      if (!fs.existsSync(path.join(root, '.git', 'HEAD'))) settle(root);
      // `savePlan` finds a run store by its repository's key; the repository may be gone, so the store names itself.
      gitIn(root, 'config', '--local', 'pilot.plans', entry.name);
      for (const slug of unsaved) savePlan({ repo: root, slug, artefact: `plans/${slug}/architecture.md`, message: `save ${slug} for an export` });
    }
    if (!fs.existsSync(path.join(root, '.git', 'HEAD')) || gitIn(root, 'for-each-ref', MAIN) === '') continue;
    const text = withTempFile((file) => {
      gitIn(root, 'bundle', 'create', '-q', file, MAIN);
      return fs.readFileSync(file, 'base64');
    });
    entries.push({ name, text });
  }
  return entries;
}

/**
 * The first folder in or under `run` that git would take for a bare repository: a `HEAD` beside `objects` and `refs`,
 * which need only exist, or beside a `commondir` that says where they are. The disk is asked for each name, not the
 * list of names: which spellings mean `refs` is the file system's to say (case, and on a Mac letters like `ſ`).
 */
function bareRepository(run) {
  const folders = fs.readdirSync(run, { recursive: true, withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => path.join(entry.parentPath, entry.name));
  return [run, ...folders].find((folder) => {
    const holds = (name) => fs.existsSync(path.join(folder, name));
    return holds('HEAD') && (holds('commondir') || (holds('objects') && holds('refs')));
  });
}

/**
 * The bundle `file` opened as a new run store at `root`: the runs it holds. No bundle carries a hook or a setting, but a
 * tree may hold a repository of its own, which any git started inside would obey: git's own check refuses a `.git`
 * folder, and `bareRepository` a bare one. A symbolic link is written as plain text.
 */
function openPlans(file, root) {
  // Anything else git would take for an address: the text `gitdir: <path>` fetches from that repository.
  if (!/^# v[23] git bundle\n/.test(fs.readFileSync(file, 'latin1'))) throw new Error('it is no git bundle');
  settle(root);
  gitIn(root, '-c', 'fetch.fsckObjects=true', 'fetch', '-q', '--update-head-ok', '--no-tags', '--no-write-fetch-head', '--no-recurse-submodules', file, `${MAIN}:${MAIN}`);
  const top = gitIn(root, 'ls-tree', '-z', MAIN).split('\0').filter(Boolean).map((line) => ({ folder: line.startsWith('040000 '), name: line.slice(line.indexOf('\t') + 1) }));
  const stray = top.find(({ folder, name }) => !folder || !isSlug(name));
  if (stray) throw new Error(`${JSON.stringify(stray.name)} is no run's folder`);
  // `-d` leaves the files out: folders, and links to another repository's commit, which would arrive as empty folders.
  const link = gitIn(root, 'ls-tree', '-r', '-d', '-z', MAIN).split('\0').find((line) => line.startsWith('160000 '));
  if (link) throw new Error(`${JSON.stringify(link.slice(link.indexOf('\t') + 1))} is a link to another repository, with none of its files`);
  gitIn(root, '-c', 'core.symlinks=false', 'reset', '-q', '--hard');
  const runs = top.map(({ name }) => name);
  for (const run of runs) {
    const bare = bareRepository(path.join(root, run));
    if (bare !== undefined) throw new Error(`${JSON.stringify(path.relative(root, bare).replaceAll('\\', '/'))} would be a repository of its own`);
  }
  return runs;
}

/**
 * The plan `entries` of a bundle put under `dir` as run stores, each with its key and its runs: every key held to the
 * allowlist, every history checked by git, L6's settings made here. Throws naming the entry, leaving `dir` as it was,
 * for one that fails and one already there.
 */
export function placePlans(entries, dir) {
  for (const { name } of entries) {
    if (planKey(name) === null) throw new Error(`entry: ${JSON.stringify(name)} is not one a bundle may carry`);
    if (fs.existsSync(path.join(dir, planFolder(name)))) throw new Error(`${path.join(dir, planFolder(name))} is already there`);
  }
  const made = [];
  try {
    return entries.map(({ name, text }) => {
      const root = path.join(dir, planFolder(name));
      made.push(fs.mkdirSync(root, { recursive: true }));
      return withTempFile((file) => {
        fs.writeFileSync(file, text, 'base64');
        try {
          return { key: planKey(name), runs: openPlans(file, root) };
        } catch (error) {
          throw new Error(`entry: ${name} cannot be opened (${firstLine(error)})`);
        }
      });
    });
  } catch (error) {
    for (const root of made) fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
    throw error;
  }
}
