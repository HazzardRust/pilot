/**
 * The look (handoff-mod L1): one decision over the deck for one repository, answering one `Outcome`, run as a
 * CLI by the mod (`hooks/handoff-mod.mjs`) through `$.process.run`. It waits only for the lane's marker, at most
 * `SETTLE_MS`; the mod does the clearing
 * and the submitting, and this file decides whether to.
 *
 *   node <root>/deck/run-look.mjs <op> [--id itm_<hex>] [--why <text>] [--typed] [--transcript <path>] [--before <n>] [--after <n>]
 *
 * prints one JSON `Outcome` line and exits 0; a refused argument exits 2 with no line, before anything is read.
 *
 * `turn` answers `clear` only in the session that posted the newest open hand-off (A6, its
 * `claims/posted-<session pid>.stamp`) and only once, by the `wx` claim `clear-typed-<id>` (L2). `cleared`
 * answers the fresh session's first prompt once the SessionStart lane has marked it (L3), drops the posted
 * stamp, and is the one place that logs the hand-off taken (L9); for an idle hand-off it answers `letgo` at once,
 * keeping the posted stamp (idle-listen L1, L4). `start` writes the session's reported-in stamp
 * and releases the directory's co-pilot, chaining nothing (L12, L13). A live co-pilot never holds the clear (handoff-no-wait L2), and a
 * clear starts the directory's 5-minute cooldown (L6). A hand-off that did not start is said aloud once per id.
 * `wake` (idle-listen L5, L7) answers a let-go session `clear` once, by the `wx` claim `wake-<id>`, when
 * `/api/record`'s `idle.wakes` names a reply; `--typed` resolves the idle hand-off instead.
 *
 * With `--transcript`, `turn` may answer `compact` instead of `clear` (compaction-trial L2): `deck/compact-policy.mjs`
 * decides which, and the compaction mark tells the lane and `cleared`. A mod that passes none is always told `clear`
 * (E10). `uncompacted` answers the clear that follows a compaction that was skipped or threw. `open` answers whether a
 * hand-off a turn overtook is still open, and whether a start has taken it; it resets nothing.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { pathToFileURL } from 'node:url';

import { resetFor } from './compact-policy.mjs';
import { isOpen, repoKey, sameRepo } from './items.mjs';
import {
  claimDir, claimNameFor, compactHanded, compactMark, isIdleHandoff, laneClaim, laneMarked, markCompact, postedFile, renewCompact, reportedFile, takeClaim, unmarkCompact, unmarkIdleHandoff,
} from './run-claim.mjs';
import { deckUrl } from './tools.mjs';
import { listeningRepo } from './wait.mjs';
import { privateDir } from '../hooks/lib/atomic-write.js';
import { bearer } from '../hooks/lib/deck-secret.js';
import { whileRefused } from '../hooks/lib/deck-wait.js';
import { log, step } from '../hooks/lib/wrapper-log.js';

const OPS = ['start', 'turn', 'open', 'cleared', 'uncompacted', 'unstarted', 'wake', 'failed'];

/** An item id as the deck mints it; nothing else reaches a file name or the mod's argv (A4). */
const ITEM_ID = /^itm_[0-9a-f]{1,40}$/;

/** A main session's transcript, absolute and named by the session's uuid (compaction-trial A10); no other path is read. */
const TRANSCRIPT = /^(?:[A-Za-z]:[\\/]|\/)(?:.*[\\/])?([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.jsonl$/;

/** A token count as the mod passes it. */
const COUNT = /^\d{1,9}$/;

/** The pilot's own hand-off kind: known to the deck, never in `KINDS` (thread-types-phase L4). */
const HANDOFF_KIND = 'handoff';

/** The deck's own default window, which is also the lane's and the stop gate's. */
const MAX_ITEMS = 20;

/** A loopback socket answers in single-digit milliseconds or not at all. */
const REQUEST_TIMEOUT_MS = 1500;

/**
 * The one deck read of `turn`, `open` and `uncompacted`, which decides the clear: a busy deck answers it in seconds (handoff-mod-reasons spec 9,
 * A2), and a read given up on is a hand-off left uncleared. Every other request keeps `REQUEST_TIMEOUT_MS`.
 */
const TURN_READ_TIMEOUT_MS = 5000;

/** What this is willing to read from a deck it cannot vouch for. */
const MAX_RESPONSE_CHARS = 2 * 1024 * 1024;

/** The directory's cooldown, one per repository so a restarted session keeps it (L6); its mtime is the clear. */
const cooldownFile = (repo) => path.join(claimDir(), `cleared-${crypto.createHash('sha256').update(repoKey(repo)).digest('hex').slice(0, 16)}.stamp`);

/**
 * How long after a clear no hand-off of the directory is cleared, whatever the deck says. The claim makes one
 * hand-off clear once; it is silent about a stream of fresh ids, and the deck mints one for any loopback poster.
 * A genuine hand-off takes tens of minutes of context to reach, so five costs the honest case nothing.
 */
const CLEAR_COOLDOWN_MS = 5 * 60 * 1000;

/** What `unstarted` may be told, and what `cleared` adds; nothing else reaches a log line or a reply (A4). */
const CAUSES = {
  'no marker': 'the fresh session was not handed the body (no lane marker)',
  refused: 'the first prompt was refused (a Stop hold?)',
  'no turn': 'no turn started within 60 s of the first prompt',
};
const UNSTARTED_WHY = ['refused', 'no turn'];

/** What `uncompacted` may be told, each as its log line says it: a hook refused the compaction, the call threw, or no lane handed the record over. */
const UNCOMPACTED = { skipped: 'not compacted (skipped)', threw: 'not compacted (threw)', unhanded: 'compacted, nothing handed over' };
const UNCOMPACTED_WHY = Object.keys(UNCOMPACTED);

/** Why a reset leaves a hand-off that a start took while its session was being compacted. */
const TAKEN = 'another session has picked it up';

/** What `failed` may be told (handoff-mod-reasons L1, L2): the one-shot look the mod got back as null, and how. */
const FAILED_OPS = ['turn', 'open', 'cleared', 'uncompacted'];
const FAILED_WHY = ['exited', 'unparsed', 'threw'];

/** How recent another session's posted stamp must be for "this session posted no hand-off" to be said (A1). */
const FOREIGN_POST_MS = 60 * 60 * 1000;

/** The fresh session's first prompt, a fixed literal: the lander is the deck's to start, never a session's (standing-lander L11). */
const FIRST_PROMPT = 'Pick up the hand-off on the deck.';

/**
 * The one hand-off this directory should act on, or null. Newest first, and the newest is the only candidate:
 * falling back to the one below it would replay a finished run's hand-off. Openness is checked even though the
 * read asks for open threads only, so an older daemon degrades to silence.
 */
function pickup(items, cwd) {
  for (let i = items.length - 1; i >= 0; i -= 1) {
    const candidate = items[i];
    if (!candidate || candidate.kind !== HANDOFF_KIND) continue;
    if (!sameRepo(candidate.repo, cwd)) continue;
    if (!isOpen(candidate)) continue;
    if (typeof candidate.id !== 'string' || candidate.id === '') continue;
    return candidate;
  }
  return null;
}

/** A request's own deadline. */
const deadline = (timeoutMs = REQUEST_TIMEOUT_MS) => AbortSignal.timeout(timeoutMs);

/** A whole JSON body, or a refusal past `MAX_RESPONSE_CHARS`: the deck's port trusts any loopback caller. */
async function bodyOf(response, what) {
  const decoder = new StringDecoder('utf8');
  let text = '';
  for await (const chunk of response.body ?? []) {
    text += decoder.write(chunk);
    if (text.length > MAX_RESPONSE_CHARS) throw new Error(`the deck answered ${what} with more than this will read`);
  }
  return JSON.parse(text);
}

/** One request to the deck, the secret read first and each time (deck-token L6). */
function deckFetch(route, { headers, ...init }) {
  const authorization = bearer();
  return fetch(`${deckUrl()}${route}`, { ...init, headers: { ...headers, ...authorization } });
}

/**
 * The open threads, asked for **without** a `repo`: a read naming one marks the user's replies delivered
 * (`deck/server.mjs`) and would switch off the Stop gate. The join is made on the item's own `repo`.
 */
async function openItems({ timeoutMs = REQUEST_TIMEOUT_MS } = {}) {
  const response = await deckFetch('/api/tool', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'deck_read', arguments: { open: true, limit: MAX_ITEMS, messages: 'all' } }),
    signal: deadline(timeoutMs),
  });
  if (!response.ok) throw new Error(`the deck answered deck_read with ${response.status}`);
  const read = JSON.parse((await bodyOf(response, 'deck_read'))?.content?.[0]?.text ?? 'null');
  return Array.isArray(read?.items) ? read.items : [];
}

/**
 * A hand-off that went wrong, told to the user rather than left as an idle session: a reply on the hand-off's
 * thread, and a line in this directory's chat when the thread refuses it, as a closed one does (handoff-prompt
 * spec 3), or always when `both`. Never a prompt: nothing says which session it would land in. A deck that will
 * not take a reply is logged and left.
 */
async function sayAloud(handoff, cwd, read, text, { both = false } = {}) {
  // Each post on its own: a thread the user closed during the wait refuses its reply, and
  // the chat line is then the only notice left.
  const say = async (where, post) => {
    try {
      await post();
      return true;
    } catch (err) {
      log(`mod: could not post the notice for ${handoff.id} on the ${where} (${err?.message ?? err})`);
      return false;
    }
  };
  if ((await say('thread', () => reply(handoff.id, text))) && !both) return;
  await say('chat', async () => {
    const chat = (await read()).find((i) => i?.kind === 'chat' && sameRepo(i.repo, cwd) && typeof i.id === 'string');
    if (chat) await reply(chat.id, text);
  });
}

/** One `deck_reply`, whose answer is prose rather than JSON. */
async function reply(id, text) {
  const response = await deckFetch('/api/tool', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'deck_reply', arguments: { id, text } }),
    signal: deadline(),
  });
  await response.body?.cancel();
  if (!response.ok) throw new Error(`the deck answered deck_reply with ${response.status}`);
}

/** The id this session's `pilot handoff` posted, or null. */
function postedBy(pid) {
  try {
    const id = fs.readFileSync(postedFile(pid), 'utf8').trim();
    return ITEM_ID.test(id) ? id : null;
  } catch {
    return null;
  }
}

const none = (why) => ({ act: 'none', why });

/** When this directory last cleared: -Infinity for never, +Infinity (held) for a stamp that cannot be read. */
function clearedAt(repo) {
  try {
    return fs.statSync(cooldownFile(repo)).mtimeMs;
  } catch (err) {
    return err?.code === 'ENOENT' ? -Infinity : Infinity;
  }
}

/** The cooldown starts at `now`; a stamp that cannot be written costs the bound, never the clear. */
function stampCleared(repo, now) {
  try {
    fs.writeFileSync(cooldownFile(repo), '');
    fs.utimesSync(cooldownFile(repo), new Date(now), new Date(now));
  } catch (err) {
    log(`mod: could not stamp the cooldown (${err?.message ?? err})`);
  }
}

/**
 * A `turn` that answers none, said in one line (handoff-mod-reasons spec 1), and, for a hand-off this session
 * posted, one `held` trace row keyed by it with the code (handoff-trace L3).
 */
function noClear(pid, why, held) {
  log(`mod: no clear ${pid} (${why})`);
  if (held?.item) step({ step: 'held', kind: HANDOFF_KIND, item: held.item, reason: held.reason });
  return none(why);
}

/**
 * What a failed read says: a system code where there is one (ECONNREFUSED), else the error's name (TimeoutError,
 * whose DOMException `code` is a legacy number); a plain Error says its message.
 */
function failureOf(cause) {
  const code = cause?.cause?.code ?? cause?.code;
  return typeof code === 'string' ? code : cause?.name && cause.name !== 'Error' ? cause.name : cause?.message ?? cause;
}

/** The held code for a failed read: the abort's name, the refused socket, or anything else. */
const heldFor = (what) => (what === 'TimeoutError' ? 'deck timeout' : what === 'ECONNREFUSED' ? 'deck refused' : 'deck error');

/** One one-shot read, timed on the monotonic clock and its answer logged with the item count (handoff-trace L4). */
async function timedRead(op, read, clock, timeoutMs = 0) {
  const started = clock(); // monotonic, like the abort's timer: the wall clock can read the same wait a ms short
  try {
    const items = await read();
    log(`mod: deck read ${op} answered in ${Math.ceil(clock() - started)} ms (${Array.isArray(items) ? items.length : 0} items)`);
    return { items };
  } catch (cause) {
    const what = String(failureOf(cause));
    const measured = Math.ceil(clock() - started);
    // the abort's timer can fire a fraction of a ms early against the clock: a timeout never logs under its own bound
    return { what, ms: what === 'TimeoutError' ? Math.max(measured, timeoutMs) : measured };
  }
}

/**
 * The other session that posted a hand-off under `FOREIGN_POST_MS` ago, newest first, or null (A1): a pid mismatch
 * is the one "posted no hand-off" worth a line. Only the pid in the file name and its mtime are read.
 */
function foreignPost(pid, at) {
  let newest = null;
  try {
    for (const name of fs.readdirSync(claimDir())) {
      const other = /^posted-(\d+)\.stamp$/.exec(name)?.[1];
      if (other === undefined || Number(other) === pid) continue;
      const mtimeMs = fs.statSync(path.join(claimDir(), name)).mtimeMs;
      if (mtimeMs <= at && at - mtimeMs < FOREIGN_POST_MS && (newest === null || mtimeMs > newest.mtimeMs)) newest = { pid: other, mtimeMs };
    }
  } catch {
    // a claim directory that cannot be read is no evidence of a mismatch
  }
  return newest;
}

async function turn(repo, pid, transcript, { read, now, clock }) {
  const posted = postedBy(pid); // asked first: a session that posted nothing reads nothing
  const at = now();
  if (!posted) {
    const other = foreignPost(pid, at);
    if (!other) return none('this session posted no hand-off');
    return noClear(pid, `this session posted no hand-off; session ${other.pid} posted one ${Math.round((at - other.mtimeMs) / 60_000)} min ago`);
  }
  const held = (reason) => ({ item: posted, reason });
  if (at - clearedAt(repo) < CLEAR_COOLDOWN_MS) return noClear(pid, 'cleared less than 5 minutes ago', held('cooldown')); // asked before the deck
  const { items, what, ms } = await timedRead('turn', read, clock, TURN_READ_TIMEOUT_MS);
  if (what !== undefined) return noClear(pid, `the deck did not answer: ${what} after ${ms} ms`, held(heldFor(what)));
  const handoff = pickup(items, repo);
  if (!handoff) return noClear(pid, `${posted} was closed before the turn ended`, held('closed'));
  if (handoff.id !== posted) return noClear(pid, `${posted} is superseded`, held('superseded')); // the newer id is deck text, never echoed
  if (laneMarked(handoff.id)) return noClear(pid, `${handoff.id} is already picked up`, held('picked up'));
  if (!takeClaim(claimNameFor(handoff.id))) return noClear(pid, `${handoff.id} is already cleared`, held('claimed'));
  stampCleared(repo, at);
  return { act: resetOf(handoff, transcript, repo, pid), id: handoff.id };
}

/** `compact` or `clear` for a claimed hand-off, a clear's reason said in one line. The mark comes first: without it the lane cannot tell. */
function resetOf(handoff, transcript, repo, pid) {
  const session = TRANSCRIPT.exec(transcript ?? '')?.[1];
  let reset = { act: 'clear', why: 'no transcript passed' };
  if (session) {
    try {
      reset = resetFor({ transcript, handoff, repo });
    } catch (err) {
      reset = { act: 'clear', why: `the policy threw: ${err?.message ?? err}` }; // the claim is taken: it must still clear
    }
  }
  if (reset.act === 'compact' && !markCompact(handoff.id, { session, nth: reset.nth, pid })) reset = { act: 'clear', why: 'the compaction mark was not written' };
  if (reset.act === 'clear') log(`mod: clears ${handoff.id} (${reset.why})`);
  else log(`mod: compacts ${handoff.id} (number ${reset.nth}${reset.left === null ? '' : `, the last left ${reset.left}`})`);
  return reset.act;
}

/**
 * Says once per id, whatever the cause, that a hand-off did not start: a reply on its thread (and the chat when
 * `both`, or when the thread refuses) and one log line. The `wx` claim `said-<id>` is the once.
 */
async function unstarted(repo, id, why, read, { both = false } = {}) {
  if (takeClaim(`said-${id}`)) {
    log(`mod: not started ${id} (${why})`);
    await sayAloud({ id }, repo, read, `hand-off ${id} not started: ${CAUSES[why]}; look at the terminal`, { both });
  }
  return { act: 'said', id, why };
}

/**
 * How long `cleared` waits for the lane's marker. The host's `$.command.run` only queues the clear, so the mod's
 * `cleared` starts beside the SessionStart lane, not after it (live: 5 ms early); the lane's own timeout is 5 s.
 */
const SETTLE_MS = 3000;
const MARKER_POLL_MS = 50;

/** Whether the lane has marked `id`, as `marked` tells, polled until `settleMs` has passed. */
async function markedWithin(id, settleMs, marked = laneMarked) {
  for (const end = Date.now() + settleMs; !marked(id); ) {
    if (Date.now() >= end) return false;
    await new Promise((resolve) => setTimeout(resolve, MARKER_POLL_MS));
  }
  return true;
}

async function cleared(repo, pid, id, sizes, read, settleMs, clock) {
  // An idle hand-off lets the session go (idle-listen L1, L4): the lane leaves it unmarked, and the posted
  // stamp stays so the wake knows this session posted it.
  if (isIdleHandoff(id)) {
    log(`mod: let go ${id}`);
    step({ step: 'letgo', kind: HANDOFF_KIND, item: id, reason: 'idle' }); // by design, never a failure (handoff-trace A4)
    return { act: 'letgo', id };
  }
  const mark = compactMark(id);
  if (mark) return compacted(pid, id, mark, sizes, settleMs);
  if (postedBy(pid) === id) fs.rmSync(postedFile(pid), { force: true });
  // A clear no lane answered is said in the chat too (S17, A8 option B): the thread may be the body nobody got.
  if (!(await markedWithin(id, settleMs))) return unstarted(repo, id, 'no marker', read, { both: true });
  log(`mod: cleared ${id}`);
  step({ step: 'cleared', kind: HANDOFF_KIND, item: id });
  // For a queued lander; a deck that does not answer names none, and is said.
  const { items = [], what, ms } = await timedRead('cleared', read, clock);
  if (what !== undefined) log(`mod: deck read cleared: the deck did not answer: ${what} after ${ms} ms`);
  return submit(id);
}

/** The first prompt, the same after a clear and after a compaction. */
function submit(id) {
  log(`mod: submitted ${id}`);
  step({ step: 'submitted', kind: HANDOFF_KIND, item: id });
  return { act: 'submit', id, prompt: FIRST_PROMPT };
}

/**
 * `cleared` after a compaction: its one log line and trace row, then the first prompt. One whose lane handed nothing
 * over is answered with a clear (E6), which gives the lane its second try, unless another session has the hand-off. One
 * that did takes the lane's claim, so no later start is handed it too but a `/clear` typed meanwhile, which runs next:
 * the mark is left to go stale, so the lane knows that clear for this process's. The size
 * after is Claude Code's own figure, which leaves out the fixed part (A13); the left size is logged at the next fill.
 */
async function compacted(pid, id, { session, nth }, { before, after }, settleMs) {
  const handed = await markedWithin(id, settleMs, compactHanded);
  const lost = !(handed && takeClaim(laneClaim(id))) && laneMarked(id);
  if (lost || !handed) unmarkCompact(id);
  const end = lost ? `, ${TAKEN}: left` : handed ? '' : ', nothing handed over: clears';
  log(`mod: compacted ${id} (number ${nth}, before ${before ?? 'unread'}, after ${after ?? 'unread'} by Claude Code's count${end})`);
  if (lost) return none(TAKEN);
  if (!handed) return { act: 'clear', id };
  step({ step: 'compacted', kind: HANDOFF_KIND, item: id, session, tokens: before });
  if (postedBy(pid) === id) fs.rmSync(postedFile(pid), { force: true });
  return submit(id);
}

/** Why hand-off `id` is no longer the directory's open one, or null when it still is; a deck that did not answer is a `held` row too. */
async function notOpen(op, repo, id, read, clock) {
  const { items, what, ms } = await timedRead(op, read, clock, TURN_READ_TIMEOUT_MS);
  if (what === undefined) return pickup(items, repo)?.id === id ? null : 'closed or superseded';
  step({ step: 'held', kind: HANDOFF_KIND, item: id, reason: heldFor(what) });
  return `the deck did not answer: ${what} after ${ms} ms`;
}

/**
 * Whether a hand-off a turn overtook is still open, and whether a start has taken it: the mod then does the reset it
 * held, or sends the first prompt it held. A compaction that still waits has its mark counted from now; one given up
 * loses it. One that Claude Code made during that turn was handed the record, so the hand-off is taken.
 */
async function open(repo, id, read, clock) {
  const why = await notOpen('open', repo, id, read, clock);
  if (compactHanded(id)) takeClaim(laneClaim(id));
  const taken = laneMarked(id);
  if (why !== null || taken) unmarkCompact(id);
  else renewCompact(id);
  log(`mod: ${id} waited for a turn; ${why ?? (taken ? 'still open, picked up' : 'still open')}`);
  return why === null ? { act: 'open', id, taken } : none(why);
}

/**
 * A compaction that did not happen, or threw (spec 5): a clear on the same hand-off, unless a turn that ran meanwhile
 * closed it (E5) or another session has picked it up. The mark goes first, so the clear's `cleared` waits for the
 * lane's `handoff-<id>` as today. The cooldown does not hold it (A11).
 */
async function uncompacted(repo, id, why, read, clock) {
  unmarkCompact(id);
  const left = (await notOpen('uncompacted', repo, id, read, clock)) ?? (laneMarked(id) ? TAKEN : null);
  log(`mod: ${id} ${UNCOMPACTED[why]}; ${left === null ? 'clears' : `not cleared, ${left}`}`);
  return left === null ? { act: 'clear', id } : none(left);
}

/**
 * The items `/api/record?repo=` says would wake this directory's pilot. A read that marks nothing delivered, so
 * the reply is left for the fresh context's own wait (L5).
 */
async function recordWakes(repo) {
  const response = await deckFetch(`/api/record?repo=${encodeURIComponent(repo)}`, { method: 'GET', signal: deadline() });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`the deck answered /api/record with ${response.status}`);
  }
  const wakes = (await bodyOf(response, '/api/record'))?.idle?.wakes;
  return Array.isArray(wakes) ? wakes : [];
}

const gone = (why) => ({ act: 'gone', why });

/**
 * A let-go session's poll (idle-listen L5-L7). Only the session that posted the idle hand-off, while it is still
 * the directory's open one: anything else is `gone`, which ends the poll. A typed prompt resolves it. A waking reply
 * answers `clear` once, by the `wx` claim `wake-<id>`, and drops the idle mark so the lane picks the hand-off up.
 */
async function wake(repo, pid, id, typed, { read, wakes }) {
  if (postedBy(pid) !== id) return gone(`${id} is not this session's`);
  if (pickup(await read(), repo)?.id !== id) return gone(`${id} is closed or superseded`);
  // Before the idle check: a poll's wake that won the claim just ahead of the typed turn has dropped the mark, and
  // the mod, its let-go already ended, runs none of that wake's clear, so the hand-off is still to resolve.
  if (typed) {
    await resolve(id, 'taken by a typed prompt');
    unmarkIdleHandoff(id);
    log(`mod: typed ${id}`);
    return gone(`${id} was taken by a typed prompt`);
  }
  if (!isIdleHandoff(id)) return none(`${id} is not let go`);
  if ((await wakes(repo)).length === 0) return none('no reply wakes it');
  if (!takeClaim(`wake-${id}`)) return none(`${id} is already woken`);
  unmarkIdleHandoff(id);
  log(`mod: woken ${id}`);
  step({ step: 'woken', kind: HANDOFF_KIND, item: id });
  return { act: 'clear', id };
}

/** One `deck_resolve`, whose answer is prose rather than JSON. */
async function resolve(id, resolution) {
  const response = await deckFetch('/api/tool', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'deck_resolve', arguments: { id, resolution } }),
    signal: deadline(),
  });
  await response.body?.cancel();
  if (!response.ok) throw new Error(`the deck answered deck_resolve with ${response.status}`);
}

/**
 * Reported in: the stamp `pilot handoff` reads, written first. Then one `POST /api/started`, which releases the
 * directory's co-pilot, whose session is gone (L13), and chains nothing (L12). A deck that does not answer is
 * logged and costs the release only.
 */
async function start(repo, pid) {
  try {
    privateDir(path.dirname(claimDir()));
    privateDir(claimDir());
    fs.writeFileSync(reportedFile(pid), new Date().toISOString());
  } catch (err) {
    return none(`could not report in (${err?.message ?? err})`);
  }
  try {
    // The start races the deck's own start: a refused release sent nothing, so it waits for the deck, up to 3 s
    // (session-start-deck-wait). Each attempt carries its own deadline.
    const { value: response, waitedMs } = await whileRefused(() => deckFetch('/api/started', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ repo }),
      signal: deadline(),
    }));
    if (waitedMs > 0) log(`mod: deck answered after ${waitedMs} ms`);
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`the deck answered /api/started with ${response.status}`);
    }
    if ((await bodyOf(response, '/api/started'))?.released === true) return none('released');
  } catch (err) {
    log(`mod: could not release the co-pilot at start (${err?.cause?.code ?? err?.message ?? err})`);
  }
  return none('reported in');
}

/**
 * One look. `deps` stand in for the deck read, the clock, the parent pid and the marker wait in
 * a test. The session is the look's parent, the Claude Code process whose mod ran it, never `CLAUDE_PID`: the host
 * does not set it for a mod's process, so there it is only ever inherited from an outer session (F15).
 */
export async function look(op, args = {}, deps = {}) {
  const { read = openItems, now = Date.now, clock = () => performance.now(), ppid = process.ppid, settleMs = SETTLE_MS, wakes = recordWakes } = deps;
  const repo = args.repo ?? listeningRepo(process.cwd());
  const pid = ppid;
  const patient = deps.read ?? (() => openItems({ timeoutMs: TURN_READ_TIMEOUT_MS })); // for a read that decides a clear
  if (op === 'start') return start(repo, pid);
  if (op === 'turn') {
    // The read's own failure is already logged inside `turn`; a throw that gets here is from anywhere else in it.
    return turn(repo, pid, args.transcript, { read: patient, now, clock }).catch((cause) =>
      noClear(pid, `the look threw: ${cause?.name ?? 'Error'}: ${String(cause?.message ?? cause).replace(/\s*\n\s*/g, ' ')}`, { item: postedBy(pid), reason: 'look threw' }));
  }
  if (op === 'failed') return failed(args.op, args.why);
  if (!ITEM_ID.test(args.id ?? '')) return none(`${op} needs an item id`);
  if (op === 'cleared') return cleared(repo, pid, args.id, { before: countOf(args.before), after: countOf(args.after) }, read, settleMs, clock);
  if (op === 'open') return open(repo, args.id, patient, clock);
  if (op === 'uncompacted' && UNCOMPACTED_WHY.includes(args.why)) return uncompacted(repo, args.id, args.why, patient, clock);
  if (op === 'unstarted' && UNSTARTED_WHY.includes(args.why)) return unstarted(repo, args.id, args.why, read);
  if (op === 'wake') return wake(repo, pid, args.id, args.typed === true, { read, wakes });
  return none(`${op} is not a look`);
}

/** A size as the CLI or a test passes it, or undefined for one that is no count. */
const countOf = (value) => (COUNT.test(value ?? '') ? Number(value) : undefined);

/** A look the mod got back as null, said in one line (L1); both words are literals from a fixed set (A4). */
function failed(op, why) {
  if (!FAILED_OPS.includes(op) || !FAILED_WHY.includes(why)) return none('failed needs a one-shot op and a known why');
  log(`mod: look failed ${op} (${why})`);
  return none(why);
}

const FLAGS = { '--id': 'id', '--why': 'why', '--op': 'op', '--transcript': 'transcript', '--before': 'before', '--after': 'after' };

/** The flags one op alone takes, each with the shape its value must have. */
const SHAPED = { transcript: ['turn', TRANSCRIPT], before: ['cleared', COUNT], after: ['cleared', COUNT] };

/** The `--why` each op takes, and only those ops take one. */
const WHYS = { uncompacted: UNCOMPACTED_WHY, unstarted: UNSTARTED_WHY, failed: FAILED_WHY };

/** The op and its arguments, or null for anything refused. */
function parse(argv) {
  const [op, ...rest] = argv;
  if (!OPS.includes(op)) return null;
  const args = {};
  // `--typed` takes no value, and only `wake` takes it, last.
  if (op === 'wake' && rest.at(-1) === '--typed') {
    args.typed = true;
    rest.pop();
  }
  for (let i = 0; i < rest.length; i += 2) {
    const name = Object.hasOwn(FLAGS, rest[i]) ? FLAGS[rest[i]] : undefined;
    const value = rest[i + 1];
    if (!name || typeof value !== 'string' || value === '' || name in args) return null;
    args[name] = value;
  }
  if (args.id !== undefined && !ITEM_ID.test(args.id)) return null;
  if (['open', 'cleared', 'uncompacted', 'unstarted', 'wake'].includes(op) && args.id === undefined) return null;
  for (const [name, [only, shape]] of Object.entries(SHAPED)) if (args[name] !== undefined && (op !== only || !shape.test(args[name]))) return null;
  if (args.why !== undefined ? !Object.hasOwn(WHYS, op) || !WHYS[op].includes(args.why) : Object.hasOwn(WHYS, op)) return null;
  if (args.op !== undefined ? op !== 'failed' || !FAILED_OPS.includes(args.op) : op === 'failed') return null;
  if (op === 'failed' && args.id !== undefined) return null;
  return { op, args };
}

/** The CLI: one JSON `Outcome` line and 0, or 2 and no line for a refused argument. */
export async function main(argv, { out = (line) => process.stdout.write(`${line}\n`) } = {}) {
  const parsed = parse(argv);
  if (!parsed) {
    process.stderr.write('usage: run-look.mjs <start|turn|open|cleared|uncompacted|unstarted|wake|failed> [--id itm_<hex>] [--op turn|open|cleared|uncompacted] [--why <text>] [--typed] [--transcript <path>] [--before <n>] [--after <n>]\n');
    return 2;
  }
  let outcome;
  try {
    outcome = await look(parsed.op, parsed.args);
  } catch (err) {
    outcome = none(`the deck did not answer (${err.cause?.code ?? err.message})`);
  }
  out(JSON.stringify(outcome));
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}
