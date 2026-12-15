/**
 * How much of the user's allowance is gone: the context window, the five-hour
 * limit and the weekly one, read out of the file the status line writes.
 *
 * Two of the three are the account's and the same wherever they are read; the
 * context window is one *deck's*, which is why every reading here is asked for
 * a directory (spec 31). The file holds one entry per directory beside its
 * account-wide figures, and this asks it about one.
 *
 * The deck does not measure any of this and cannot. Live usage reaches a Claude
 * Code session on exactly one surface — the status line's stdin — so
 * `hooks/context-usage-statusline.js` renders it and drops a snapshot in
 * `~/.claude/context-usage-state.json` for anything else that wants it. This
 * module is a reader of that file and never a writer of it (spec 11, D16): the
 * hook is its single writer, and a second one would only be a new way for the
 * status line and the page to disagree.
 *
 * The path, the window and the expiry rule come from `hooks/lib/usage-state.js`,
 * dependency-free CommonJS that the hooks and this ESM reader both load.
 *
 * Everything below is written for a file this program did not write and cannot
 * fix. It is absent on a machine whose status line has never run, empty or half
 * a JSON object when a reader catches it mid-write, and missing whole readings
 * on the auth modes that carry no rate limits — so every field is checked, and
 * a reading the file does not give is `null`, which the page says as "unknown".
 * Nothing here throws, because the page has to keep working when it cannot say
 * a number.
 */

import fs from 'node:fs';
import { createRequire } from 'node:module';

import { freshRuns, repoKey } from './runs.mjs';
import { deckSnapshot } from './store-snapshot.mjs';
import usageState from '../hooks/lib/usage-state.js';
import guardStatus from '../hooks/lib/guard-status.js';

// The path, the twelve-hour window and when a limit has expired are `hooks/lib/usage-state.js`'s,
// the one place the writer, the alert hook and this reader share.
const { statePath, readState, ENTRY_WINDOW_MS, liveLimit } = usageState;
const { bandFor, tokens: tokensText } = guardStatus;
// The guard owns the count's lookup and the mark (handoff-over-mark L3): asked, never copied into deck/.
const { countAt, pastAdvisoryAt } = createRequire(import.meta.url)('../hooks/context-size-guard.js');

/**
 * A percentage, as the status line shows it. Rounded, because the figure on the
 * page has to be the figure on the line and the line is `toFixed(0)`; anything
 * that is not a finite number is no reading at all.
 */
const percent = (pct) => (Number.isFinite(pct) ? Math.round(pct) : null);

/**
 * A reset time as the browser's `<time datetime>` wants it. The hook writes
 * unix epoch *seconds*, per the Claude Code payload it reads them from; the
 * page needs an ISO stamp, and this is the one place that knows both.
 *
 * `toISOString` throws on a date outside the range one can hold, so the number
 * is converted and then checked rather than trusted: a stamp the deck cannot
 * read is no stamp, and must not cost the reading it was attached to.
 */
function stampOf(seconds) {
  if (!Number.isFinite(seconds)) return null;
  const at = new Date(seconds * 1000);
  return Number.isNaN(at.getTime()) ? null : at.toISOString();
}

/** A rate limit: its percentage, and when it goes back to nothing; none once that time has passed. */
function limitOf(stored) {
  const block = liveLimit(stored, Date.now());
  const pct = percent(block?.pct);
  return pct === null ? null : { pct, resetsAt: stampOf(block.resetsAt) };
}

/**
 * Who owns a reading in `dir` (L2): `owners`, the session keys of the served runs
 * in that directory, and `owned`, every stored run's, a dismissed or stale one's
 * too, so its session is a sibling's and never an unowned entry (A3). The chain and
 * the posted row pass the same two to the guard, so a tab, the chain and the
 * hand-off figure read one entry (spec 1b). The runs are the store's cached parse
 * (`deckSnapshot`), not a fresh read per call. A store that cannot be read is
 * `null`, which every caller reads as no reading: with no owners known, any entry
 * could be a sibling's.
 */
export function runOwners(dir, runs = null) {
  let all = runs;
  if (all === null) {
    try {
      const stored = deckSnapshot().runs;
      all = Array.isArray(stored) ? stored : [];
    } catch {
      return null;
    }
  }
  const sessions = (list) => list.map((run) => run?.session).filter((id) => typeof id === 'string');
  const key = typeof dir === 'string' && dir.trim() !== '' ? repoKey(dir) : null;
  const here = freshRuns(all).filter((run) => typeof run?.repo === 'string' && repoKey(run.repo) === key);
  return { owners: sessions(here), owned: sessions(all) };
}

/**
 * `runOwners`, narrowed to one run's `session` when the caller knows it (spec 1b, S6): two live runs
 * in one folder each read their own entry, never the newer sibling's. `owned` stays every stored run's.
 */
function ownersFor(dir, session) {
  const who = runOwners(dir);
  return who && typeof session === 'string' && session !== '' ? { ...who, owners: [session] } : who;
}

/**
 * The guard's count for `dir`, picked by the run owners, or by `session` alone when given: the one call
 * the chain, the posted row and the tab's own lookup share (spec 1b). Null is no reading, an unreadable store too.
 */
export function countFor(dir, snapshot = undefined, session = undefined) {
  const who = ownersFor(dir, session);
  return who && countAt(dir, snapshot, who);
}

/** Whether the session in `dir` is past the guard's advisory mark, on `countFor`'s entry; null is no reading. */
export function pastAdvisoryFor(dir, session = undefined) {
  const who = ownersFor(dir, session);
  return who ? pastAdvisoryAt(dir, undefined, who) : null;
}

/**
 * A count's context as the status line shows it (ADR 0264, A1): the line's own
 * `tokens` text for its count, and the band the line colours it by (`bandFor`), on
 * the guard's marks for its window. An entry with no count is no reading: the line
 * shows no `ctx` for it either, and a percentage of the window is the figure ADR
 * 0264 dropped.
 */
function countOf(count) {
  return count && { band: bandFor(count.used, count.size), text: tokensText(count.used) };
}

/**
 * One deck's context reading: the count of the entry `entryFor` picks for the
 * runs in that directory, or `null` (spec 1, L1, A3).
 *
 * Null covers the cases the page reads the same way, and deliberately so: a
 * directory the map says nothing about, a session that finished long enough ago
 * that its figure has stopped being true (L33), a snapshot written before the
 * map was keyed by session (A4), only a sibling run's entry, and a deck nobody
 * asked about. A percentage would be a claim in every one of them, and the one
 * the deck must never make is another session's.
 *
 * A blank path names no deck, for the reason `namesATab` refuses one
 * (`deck/tabs.mjs`): `path.resolve('')` is the *current* directory, so a blank
 * would quietly answer with whatever directory the daemon happens to have been
 * started in.
 */
function ctxFor(state, deck) {
  if (typeof deck !== 'string' || deck.trim() === '' || !isObject(state?.decks)) return null;
  return countOf(countFor(deck, state));
}

/**
 * The three readings for one deck, or `null` for each one the file does not
 * give. `deck` is the working directory of the deck the page is showing; the
 * overview is a page of no deck and passes none.
 *
 * Only `ctx` is that deck's. The two rate limits are the account's — one
 * allowance, spent by every session on the machine — so they read the same on
 * every tab and on the overview, which is what spec 31 asks for.
 *
 * Read fresh on every call and never held: the whole point of the figure is
 * that it is the one the status line last wrote, and a copy kept here would go
 * stale between polls with nothing to correct it (D16).
 *
 * Only the three are returned — never the `decks` map itself, which is every
 * directory on the machine and no business of a page that asked about one, and
 * never the `session_id` of whichever session wrote the file last.
 *
 * `ctx` is `{ band, text }` (`countOf`): the browser cannot load the hook's
 * formatter, so the text comes made. It carries no `resetsAt`: a context window
 * is compacted, not reset on a clock.
 */
export function readUsage(deck = null) {
  const state = readState();
  return {
    ctx: ctxFor(state, deck),
    session: limitOf(state?.session),
    weekly: limitOf(state?.weekly),
  };
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * The whole snapshot, for the usage log (ADR 0043): the two limits, every deck's
 * context reading still inside `ENTRY_WINDOW_MS`, and the file's mtime as `at`,
 * because the hook stamps nothing of its own and carries the limits forward, so
 * a limit is only as fresh as the last write. Never the `session_id`. A file
 * that is not there is `absent`; one that does not read as a JSON object, which
 * is how a reader catches it mid-write, is `malformed`. Read, never written.
 */
export function readSnapshot() {
  let at;
  let state;
  try {
    const file = statePath();
    at = fs.statSync(file).mtime.toISOString();
    state = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    return { snapshot: null, snapshotError: err?.code === 'ENOENT' ? 'absent' : 'malformed' };
  }
  if (!isObject(state)) return { snapshot: null, snapshotError: 'malformed' };
  // Folder → ctx, the newest session's per folder (L7): the map is keyed by session id, and no id reaches the log.
  const newest = new Map();
  for (const entry of Object.values(isObject(state.decks) ? state.decks : {})) {
    const when = Date.parse(entry?.at);
    if (typeof entry?.dir !== 'string' || !Number.isFinite(when) || Date.now() - when > ENTRY_WINDOW_MS) continue;
    if (percent(entry.ctx) === null) continue;
    // The folder as the writer spelled it (`repoKey`), so the log's key is unchanged from the folder-keyed map.
    const held = newest.get(entry.dir);
    if (held === undefined || when > held.when) newest.set(entry.dir, { when, ctx: percent(entry.ctx) });
  }
  const decks = Object.fromEntries([...newest].map(([dir, { ctx }]) => [dir, ctx]));
  return { snapshot: { at, session: limitOf(state.session), weekly: limitOf(state.weekly), decks } };
}
