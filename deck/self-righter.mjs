/**
 * The self-righter (self-right spec 1, 6, 7, 8, 10, 12; L4, L6, L7, L9): the deck's 60 s tick over the rights, which finds
 * each one's next move. A right being fixed or read gets its agent; one to land, to make fresh for
 * its reader or to clear gets a pass, a child; one that ended gets its one report, a closing line or a case. The commands and children only append events; this tick
 * alone writes them to the store.
 */

import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

import { EVENT } from '../hooks/lib/deck-events.js';
import { pauseOf } from './deck-pause.mjs';
import { KIND_REPORT, isOpen, messagesOf } from './items.mjs';
import { landingSpawnOptions } from './landing.mjs';
import { readTable } from './off-main.mjs';
import { oneLine } from './one-line.mjs';
import { ensureRightAgent, liveAgent } from './right-agents.mjs';
import { ENDS, eventsOf, needsPass, noteRight, rightsOf } from './rights.mjs';
import { startProgram } from './starter.mjs';
import { noteDeck } from './store-items.mjs';
import { deckSnapshot } from './store-snapshot.mjs';
import { DeckRefusal, listItems, postItem, resolveItem } from './store.mjs';
import { isPilotName } from '../scripts/pilot-branch.mjs';

/** The log each scratch deck's `off` line went to, so a tick a minute says it once. */
const toldOff = new WeakSet();
const toLog = (line) => console.error(line);

/** The agent a right waits on in each state that is neither landing nor ended. */
const ROLE_OF = Object.freeze({ fixing: 'fix', reading: 'read' });

const MAX_LINE_CHARS = 200;
/** How much of one thing a landing pass said the log keeps. */
const MAX_SAID_CHARS = 500;
/** One landing pass, run by path from the deck's own copy (L3, L6), and how long it may take: the merge's tests may be a full suite. */
const LAND = fileURLToPath(new URL('../scripts/self-right-land.mjs', import.meta.url));
const LANDING_LIMIT_MS = 2 * 3_600_000;
/** How much of a cause a report quotes; a longer one keeps its end, where a log says what failed. */
const MAX_QUOTED_CHARS = 10_000;

/** `text` as a Markdown quote, never from half an emoji: it is an agent's, a log's or a reporter's, and a report may quote a question but ask none. */
const quoted = (text) => text.slice(-MAX_QUOTED_CHARS).replace(/^[\uDC00-\uDFFF]/, '').split(/\r?\n/).map((line) => `> ${line}`).join('\n');

const short = (sha) => sha.slice(0, 7);

/**
 * The closing line of a right that ended, and its `case` where another agent must take it on. A reported problem that ends
 * unfixed always carries one: no scan finds it again, as it would a red check.
 */
function closingOf({ cause: { kind, branch, check, text }, round }, events) {
  const { type, why, case: given, sha, change, to, check: red } = events.find((event) => ENDS.has(event.type));
  const stopped = `Self-right stopped on ${branch}: `;
  switch (type) {
    case 'landed':
      // The commit is last, and each part cut by itself, so a long one costs neither the others nor the sha.
      return { line: `Self-right fixed ${oneLine(check ?? text, 60)} on ${branch}: ${oneLine(change, 70)} (${short(sha)})` };
    case 'moved': {
      const moved = `${branch} moved to ${short(to)}`;
      return { line: `Self-right stopped: ${moved}`, case: kind === 'problem' ? moved : undefined };
    }
    case 'spent': {
      const left = oneLine(`${red} still red after ${round} tries`, MAX_LINE_CHARS);
      return { line: `Self-right stopped: ${left}`, case: left };
    }
    case 'refused':
      return { line: `${stopped}the second reader refused the fix`, case: why };
    default:
      return { line: oneLine(stopped + why, MAX_LINE_CHARS), case: type === 'over' || kind === 'problem' ? given ?? why : given };
  }
}

/** The last line of every right's report, by which a second post is told. */
const markOf = (id) => `Self-right ${id}.`;

/** What a right's report says under `title`: its `reason` too, unless the title already ends on the whole of it. */
function bodyOf({ id, cause, head }, title, reason) {
  const events = eventsOf(id);
  const landed = events.find((event) => event.type === 'landed');
  // A feature branch takes a fix before its checks, so one that ended otherwise may have left it there.
  const stopped = events.find((event) => event.type === 'stopped' && event.said !== undefined);
  const pushed = !isPilotName(cause.branch) && events.some((event) => event.type === 'passed');
  return [
    ...(reason === undefined || title.endsWith(reason) ? [] : ['Why it is a case:', quoted(reason)]),
    ...(stopped === undefined ? [] : stopped.said === null ? ['The last agent left no words.'] : ["The last agent's last words:", quoted(stopped.said)]),
    `What broke on \`${cause.branch}\`, as it was reported:`,
    quoted(cause.text),
    landed ? `The fix: commit ${short(head)}, on \`${cause.branch}\` as ${short(landed.sha)}.` : head === cause.base ? 'No fix was saved.' : `The fix: commit ${short(head)} on the local branch \`fix/self-right-${id}\`, made from ${short(cause.base)}.${pushed ? ` It may have been pushed to \`${cause.branch}\` too.` : ''}`,
    markOf(id),
  ].join('\n\n');
}

/** Post `right`'s report. Words the deck refuses to store, a credential or a question, stay in the right's log. */
function post(right, title, reason, log) {
  const { id, repo, cause } = right;
  try {
    return postItem({ kind: KIND_REPORT, title, body: bodyOf(right, title, reason), repo });
  } catch (err) {
    if (!(err instanceof DeckRefusal)) throw err;
    log(`[deck] self-right ${id}'s report was refused, so it is posted without its words: ${err.message}`);
    const plain = `${reason === undefined ? '' : 'Case: '}Self-right ended on ${cause.branch}`;
    const body = `The deck would not store what this one said. Its log has it: \`rights/${id}/events.jsonl\` in the deck's store.\n\n${markOf(id)}`;
    return postItem({ kind: KIND_REPORT, title: plain, body, repo });
  }
}

/**
 * Report a right that ended, once: a closing line resolved as it is posted, or an open case with one line that wakes the
 * pilot. `posted` is written last, so a deck that died midway finds the report by the right's id and finishes it. The
 * store wakes nobody by itself: `announce` tells the parked waits and the open pages.
 */
function closeRight(right, { log, announce }) {
  const events = eventsOf(right.id);
  if (events.some((event) => event.type === 'posted')) return;
  let ended = events.find((event) => event.type === 'ended');
  if (!ended) {
    ended = { type: 'ended', ...closingOf(right, events) };
    noteRight(right.id, ended);
  }
  const isCase = ended.case !== undefined;
  const report = listItems().find((item) => item.kind === KIND_REPORT && item.body.endsWith(markOf(right.id)))
    ?? post(right, isCase ? `Case: ${ended.line}` : ended.line, ended.case, log);
  if (!isCase) {
    if (isOpen(report)) resolveItem(report.id, 'Nothing is owed.');
  } else if (!messagesOf(report).some((message) => message.event === EVENT.selfRightCase)) {
    noteDeck(report.id, EVENT.selfRightCase, 'A self-right ended as a case: its cause goes to the opportunity analyst.');
  }
  noteRight(right.id, { type: 'posted', item: report.id });
  announce('self-right');
}

/** The rights whose pass this deck started and has not heard end; a pass from before a restart holds its own lock. */
const landing = new Set();

/** Start the one pass `right` needs unless one runs: a child, so CI, git and the merge's tests never hold the deck (L6). */
function startPass({ id, repo, state }, { log, deps: { spawn = startProgram, env = process.env } }) {
  // Any value at all, as `startLanding` reads it: the one reason to set it is to stop a push, which a fresh tree makes none of.
  if (landing.has(id) || (state !== 'reading' && env.PILOT_DECK_NO_LAND)) return;
  const child = spawn(process.execPath, [LAND, id], { ...landingSpawnOptions(repo, env), stdio: ['ignore', 'ignore', 'pipe'], timeout: LANDING_LIMIT_MS, windowsHide: true });
  landing.add(id);
  child.stderr?.on('data', (said) => log(`[deck] self-right ${id}: ${oneLine(said, MAX_SAID_CHARS)}`));
  child.once('error', (err) => {
    landing.delete(id);
    log(`[deck] self-right ${id} could not be moved on: ${err.message}`);
  });
  child.once('exit', () => landing.delete(id));
}

/**
 * `right`'s next move, if it has one. A paused deck (L7) starts no agent and no pass; one that runs is left to finish.
 * Answers whether the move waits on the process list, the one thing that can place its agent's pid.
 */
function move(right, { paused, log, announce, deps }) {
  if (right.state === 'ended') {
    closeRight(right, { log, announce });
    // A repository that is gone took its branches and worktrees' records with it.
    if (!needsPass(right) || !fs.existsSync(right.repo)) return false;
  }
  if (paused) return false;
  if (needsPass(right)) {
    // An agent that has said its last word may still run, and write, in the worktree the pass is to replace or remove.
    const live = right.state === 'landing' ? null : liveAgent(right, deps);
    if (live) return live.unplaced === true;
    startPass(right, { log, deps });
    return false;
  }
  const { started, why, unplaced = false, limited = false } = ensureRightAgent(right, ROLE_OF[right.state], deps);
  if (started) announce('self-right'); // its line in Tickets (S6)
  else if (why !== 'live' && !limited) log(`[deck] no agent started for self-right ${right.id}: ${why}`);
  return unplaced;
}

/** One pass over the rights in `only` or all, each judged on what is stored now. Answers the ids of those that wait on the process list. */
function pass(deps, { log, announce }, only) {
  const rights = rightsOf().filter(({ id }) => only === undefined || only.includes(id));
  if (rights.length === 0) return [];
  const paused = pauseOf(deckSnapshot()) !== null;
  return rights.filter((right) => {
    try {
      return move(right, { paused, log, announce, deps });
    } catch (err) {
      log(`[deck] self-right ${right.id} could not move on: ${err.message}`);
      return false;
    }
  }).map(({ id }) => id);
}

/** Whether a tick's own read of the process list is still out. */
let ticking = false;
/** How old the rows may be when they land: `processOwner` allows a process's start this much, so older ones would double a live agent. */
const ROWS_LIMIT_MS = 60_000;

/**
 * The daemon's start and its 60 s tick: one pass with no process list, then, for the rights whose agent only the list can
 * place, a second over fresh rows (deck-never-blocks L7), which reads the rights and the pause again. A tick is skipped
 * while the last one's read is out. Never rejects. On a scratch deck (`scratch`) it does nothing without `PILOT_SELF_RIGHT=1`:
 * a copied store can name the user's real repositories (E14). `announce` is the daemon's `announceChange`,
 * `read` answers the rows' promise, and `deps` carries `ensureRightAgent`'s seams.
 */
export async function tickRights({ scratch = false, log = toLog, announce = () => {}, read = readTable, ...deps } = {}) {
  if (ticking) return;
  ticking = true;
  try {
    if (scratch && (deps.env ?? process.env).PILOT_SELF_RIGHT !== '1') {
      if (!toldOff.has(log)) log('[deck] self-right is off on a scratch deck');
      toldOff.add(log);
      return;
    }
    const { now = Date.now } = deps;
    const unplaced = pass(deps, { log, announce });
    if (unplaced.length === 0) return;
    // The rows are dated by the question, not the landing, which may be held up.
    const askedAt = now();
    const rows = await read();
    if (now() - askedAt > ROWS_LIMIT_MS) throw new Error('the process list came too late to judge by');
    pass({ ...deps, table: () => rows, now: () => askedAt }, { log, announce }, unplaced);
  } catch (err) {
    log(`[deck] the self-rights could not be judged: ${err?.message ?? err}`);
  } finally {
    ticking = false;
  }
}
