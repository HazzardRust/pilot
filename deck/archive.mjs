/**
 * The archive's one read-only seam (archive-page L3, L4, L5): every record kind's rows, read straight off the
 * store files. It never calls `readDeck`, `listItems` or a store writer, because `readDeck` upgrades the store
 * and recovers it from `.bak`, and both are writes. `archiveRows` withholds credentials on every string of
 * every row, `unscannedRows` on none; a kind naming a never-shown file is refused by name before anything is read.
 */

import path from 'node:path';

import audits from './archive-kinds/audits.mjs';
import backups from './archive-kinds/backups.mjs';
import classifier from './archive-kinds/classifier.mjs';
import friction from './archive-kinds/friction.mjs';
import handoffs from './archive-kinds/handoffs.mjs';
import memory from './archive-kinds/memory.mjs';
import reports from './archive-kinds/reports.mjs';
import runs from './archive-kinds/runs.mjs';
import switches from './archive-kinds/switches.mjs';
import textlogs from './archive-kinds/textlogs.mjs';
import threads from './archive-kinds/threads.mjs';
import tickets from './archive-kinds/tickets.mjs';
import trace from './archive-kinds/trace.mjs';
import usage from './archive-kinds/usage.mjs';
import { archiveSource } from './archive-cache.mjs';
import { shownRow } from './archive-withheld.mjs';
import { archivedItems } from './store-archive.mjs';
import { storeDir } from './store-dir.mjs';
import { storeText } from './store-text.mjs';

/**
 * The store files the archive never opens (spec 8, L9): they hold the secret or raw test output, this machine's
 * process state (F4), export mark and once-only notice marker, a deck file set aside unread, or Rune's speed log,
 * which is timings, not threads, and is read by `pilot speed` (rune-polish spec 3), the test ledger, read by `pilot stoppers`,
 * and the summoned explorer's settings, generated anew on every summons and a configuration, not a record, and the media
 * sweep's `media/<owner>/kept.json`, its own retention mark, whose files the closing report already shows (deck-media S8),
 * `rune.log`, the Rune window's own errors, a self-right's `rights/<id>/events.jsonl`, which holds raw check logs, and
 * `self-right.json`, its agent's settings, generated anew on every start, and `pictures/<id>/`, a screenshot helper's folder while it runs.
 */
export const NEVER_SHOWN = ['deck.secret', 'deck-open.html', 'logs/*.log', 'machine.json', 'deck.json.unreadable-*', 'exported.json', 'exported-noticed.json', 'rune-speed*.jsonl', 'tests/ledger.jsonl', 'calls/*', 'explorer-settings.json', 'pictures-*.json', 'pictures/*/*','kept.json', 'rune.log', 'events.jsonl', 'self-right.json'];

/**
 * Every record kind, a fixed list in file-name order (L4, moved by the user on itm_96d80caf8aee): a new kind adds
 * its import here, and a kind module that fails to load fails the deck's start instead of vanishing from the page.
 * A kind's `rowsOf` reads only its `files`; they key its cache (`archive-cache.mjs`).
 */
const KINDS = [audits, backups, classifier, friction, handoffs, memory, reports, runs, switches, textlogs, threads, tickets, trace, usage];

export function archiveKinds() {
  return KINDS;
}

/** A store file name pattern, `*` any run of characters but `/`, as a case-blind regular expression. */
export const filePattern = (pattern) => new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replaceAll('*', '[^/]*')}$`, 'i');

const NEVER = NEVER_SHOWN.map(filePattern);

/**
 * Whether a store file name, relative to the store, is one the archive never opens; `./` and `..` are resolved
 * first. A kind module is repository code: its `files` are what review holds it to, and this refuses by name.
 */
const neverShown = (file) => NEVER.some((pattern) => pattern.test(path.posix.normalize(file.replaceAll('\\', '/'))));

/** The live store as it stands on disk, or an empty one where it is missing or unreadable: never recovered here. */
export function liveDeck(dir) {
  const raw = storeText(dir);
  return raw === null ? { items: [] } : JSON.parse(raw);
}

/** The live items then the archived ones, one per id with a string id, the live copy first where a failed archive pass left one in both. */
export function unionOnce(live, months) {
  const seen = new Set();
  return [...live, ...months].filter((item) => {
    if (typeof item?.id !== 'string' || seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

/** Every stored item in `dir`, open ones kept: deck.json's, then each month archive's, read from those files alone. */
export function storeItems(dir) {
  return unionOnce(liveDeck(dir).items ?? [], archivedItems(dir));
}

/** Every kind's rows from `dir`, every string withheld where it holds a credential. */
export function archiveRows(dir = storeDir()) {
  return unscannedRows(dir).map(shownRow);
}

/** The kinds the archive builds: a kind naming a never-shown file is refused by name, on stderr. */
export function shownKinds() {
  return archiveKinds().filter((kind) => {
    const refused = kind.files.filter(neverShown);
    if (refused.length) console.error(`[deck] archive kind ${kind.kind} names never-shown ${refused.join(', ')}; refused`);
    return refused.length === 0;
  });
}

/**
 * Every kind's rows from `dir` as the kinds build them, no string scanned: these never leave the view worker, and
 * only the rows a page serves go through `shownRow` (archive-speed L1). They are `archiveSource`'s, held between
 * calls and rebuilt per kind when one of its files moves (archive-speed S3).
 */
export function unscannedRows(dir = storeDir()) {
  return archiveSource(dir).rows;
}
