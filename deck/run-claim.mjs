/**
 * The hand-off mod's claims and stamps (handoff-mod L1, A6): the exclusive-create claim that makes the `/clear`
 * happen once, the lane's marker, and the one spelling of the session stamps, `posted-<pid>` and `mod-<pid>`,
 * that the look (`deck/run-look.mjs`), `pilot handoff` and the deck client all read or write. A leaf: it imports
 * nothing of the deck's, so the client can use it without the store entering its graph.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { privateDir } from '../hooks/lib/atomic-write.js';

// --- the claim's spelling ---------------------------------------------------

/** Where the hooks keep their claims. Read when asked, so a test's home works. */
export const claimDir = (home = os.homedir()) => path.join(home, '.claude', 'pilot-inbox', 'claims');

/** An id made safe to put in a file name, `sessionKey`'s rule spelled again. */
const safeName = (id) => (typeof id === 'string' ? id.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64) || 'x' : 'x');

/**
 * One claim per hand-off, under a name that is not S20's.
 *
 * Both halves act on the same item and both must act: this one types the
 * `/clear`, the lane hands the body to the session the `/clear` creates. One
 * shared claim would mean whichever ran first silenced the other, so the names
 * differ by design and the test pins that they do. Keyed on the item rather
 * than the session for the lane's reason: whether `/clear` mints a fresh
 * session id is the harness's business, and "once per hand-off" is what was
 * actually asked for.
 */
export const claimNameFor = (itemId) => `clear-typed-${safeName(itemId)}`;

/**
 * The exclusive-create claim idiom, as the hooks use it: the file's existence
 * is the record that this has been done, and an exclusive create is atomic
 * across processes, so exactly one of two lookers wins it. Nothing deletes it
 * on the happy path, so there is no lock to be left held.
 */
export function takeClaim(name) {
  try {
    privateDir(path.dirname(claimDir())); // pilot-inbox itself, then its claims (L6)
    privateDir(claimDir());
    fs.closeSync(fs.openSync(path.join(claimDir(), `${name}.claim`), 'wx'));
    return true;
  } catch (err) {
    // EEXIST means it has been typed. Anything else — an unwritable home, a
    // full disk — errs towards not clearing the user's session at all,
    // which is the opposite of the hooks' bias and the right one here: the
    // worst a silent mod costs is the user typing `/clear` themselves.
    // Nothing else creates the file, so the next look retries.
    return false;
  }
}

/**
 * Whether S20's lane has handed this hand-off to a session: its claim,
 * `claimFor` in `hooks/session-handoff.js`, spelled here for this section's
 * reason.
 */
export const laneClaim = (itemId) => `handoff-${safeName(itemId)}`;
export const laneMarked = (itemId) => claimed(laneClaim(itemId)) || claimed(typedClaim(itemId));
const claimed = (name) => fs.existsSync(path.join(claimDir(), `${name}.claim`));

/**
 * The lane's claim for a `/clear` typed by hand while its session is compacted: a name of its own, since Claude Code
 * runs that clear as the compaction ends, when the look may already hold `handoff-<id>` for the session it emptied.
 */
const typedClaim = (itemId) => `typed-${safeName(itemId)}`;

// --- the session stamps -----------------------------------------------------

/** The Claude Code process: `CLAUDE_PID` when it is a positive integer, else the caller's parent. */
export function sessionPid(env, ppid) {
  const pid = /^\d+$/.test(env?.CLAUDE_PID ?? '') ? Number(env.CLAUDE_PID) : 0;
  return pid > 0 ? pid : ppid;
}

/** Posted: the id of the hand-off this session posted, so its mod, and no other session's, clears for it (A6). */
export const postedFile = (pid, home) => path.join(claimDir(home), `posted-${pid}.stamp`);

/** Reported in: the mod ran the look's `start` in this session (`pilot handoff` reads it). */
export const reportedFile = (pid) => path.join(claimDir(), `mod-${pid}.stamp`);

/**
 * Write the posted stamp for session `pid`. A stamp that cannot be written leaves the hand-off posted and the
 * session uncleared, as with no mod, and says so on stderr. Answers whether it was written.
 */
export function notePosted(pid, id, home) {
  const claims = claimDir(home);
  try {
    privateDir(path.dirname(claims));
    privateDir(claims);
    fs.writeFileSync(postedFile(pid, home), id);
    return true;
  } catch (err) {
    console.error('[pilot] the posted stamp was not written:', err.message);
    return false;
  }
}

// --- the idle mark (idle-listen L4) ------------------------------------------

/** Idle: hand-off `id` was posted by `pilot handoff --idle`, so the session lets go rather than being re-prompted. */
const idleHandoffFile = (id) => path.join(claimDir(), `idle-${safeName(id)}.stamp`);

/** Mark hand-off `id` idle. A mark that cannot be written leaves it an ordinary hand-off, and says so on stderr. */
export function markIdleHandoff(id) {
  try {
    privateDir(path.dirname(claimDir()));
    privateDir(claimDir());
    fs.writeFileSync(idleHandoffFile(id), new Date().toISOString());
  } catch (err) {
    console.error('[pilot] the idle stamp was not written:', err.message);
  }
}

/** Whether hand-off `id` is marked idle. */
export const isIdleHandoff = (id) => fs.existsSync(idleHandoffFile(id));

/** Drop hand-off `id`'s idle mark; one already gone is not an error. */
export function unmarkIdleHandoff(id) {
  try {
    fs.rmSync(idleHandoffFile(id), { force: true });
  } catch (err) {
    console.error('[pilot] the idle stamp was not removed:', err.message);
  }
}

// --- the compaction mark (compaction-trial L5) ------------------------------

/** The compaction mark: hand-off `id`'s session is being compacted, not cleared. */
const compactFile = (id) => path.join(claimDir(), `compact-${safeName(id)}.stamp`);

/** Mark hand-off `id` as the `nth` compaction of `session`, in process `pid`; false when it could not be written, so it must clear. */
export function markCompact(id, { session, nth, pid }) {
  try {
    privateDir(path.dirname(claimDir()));
    privateDir(claimDir());
    fs.writeFileSync(compactFile(id), JSON.stringify({ session, nth, pid }));
    return true;
  } catch {
    return false;
  }
}

/** Hand-off `id`'s compaction mark, or null for none that can be read. */
export function compactMark(id) {
  try {
    const { session, nth, pid } = JSON.parse(fs.readFileSync(compactFile(id), 'utf8'));
    return typeof session === 'string' && Number.isSafeInteger(nth) ? { session, nth, pid } : null;
  } catch {
    return null;
  }
}

/** How long a mark keeps other starts off its hand-off: past any compaction seen, and short enough for a session that died in one. */
const MARK_FRESH_MS = 5 * 60_000;

/** Count hand-off `id`'s mark, if it has one, from now: the reset it stands for waited for a turn. */
export function renewCompact(id) {
  try {
    fs.utimesSync(compactFile(id), new Date(), new Date());
  } catch {
    // no mark: a clear was waiting
  }
}

/** Whether hand-off `id`'s mark still counts; one dropped since it was read does not. */
function markFresh(id) {
  try {
    return Date.now() - fs.statSync(compactFile(id)).mtimeMs < MARK_FRESH_MS;
  } catch {
    return false;
  }
}

/**
 * The claim a start of session `session_id`, in Claude Code process `pid`, takes on hand-off `id`, or null when it may
 * take none. While the mark is fresh: the compaction's own for the marked session's `compact` start, unless another
 * start has the hand-off; the typed clear's for a `/clear` in the marked process, whose session is then gone, even if
 * its compaction was handed the record; none for any other. Under a stale mark: none for the marked session's
 * `compact` start, whose hand-off is old news (A8); else the lane's.
 */
export function startClaim(id, { source, session_id: session }, pid) {
  if (claimed(typedClaim(id))) return null; // the typed clear has it, and `handoff-<id>` may still be free
  const mark = compactMark(id);
  if (!mark) return laneClaim(id);
  const fresh = markFresh(id);
  if (source === 'compact' && mark.session === session) return fresh && !laneMarked(id) ? compactClaim(id) : null;
  if (!fresh) return laneClaim(id);
  return source === 'clear' && mark.pid === pid && (compactHanded(id) || !laneMarked(id)) ? typedClaim(id) : null;
}

/** Drop hand-off `id`'s compaction mark. One that stays goes stale. */
export function unmarkCompact(id) {
  try {
    fs.rmSync(compactFile(id), { force: true });
  } catch (err) {
    console.error('[pilot] the compaction mark was not removed:', err.message);
  }
}

/** The lane's claim on a compaction: a name apart from `handoff-<id>`, which a clear after a failed one still needs. */
export const compactClaim = (id) => `compacted-${safeName(id)}`;

/** Whether the lane handed `id` to the session it compacted. */
export const compactHanded = (id) => fs.existsSync(path.join(claimDir(), `${compactClaim(id)}.claim`));
