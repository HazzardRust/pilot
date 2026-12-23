/**
 * The self-righter (self-right spec 1, 6, 7, 8, 10, 12; L4, L6, L7, L9): the deck's 60 s tick over the rights, which finds
 * each one's next move. A right being fixed or read gets its agent; one whose fix was passed gets a landing pass, a child;
 * one that ended gets its one report, a closing line or a case. The commands and children only append events; this tick
 * alone writes them to the store.
 */

import { spawn as spawnChild } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { EVENT } from '../hooks/lib/deck-events.js';
import { pauseOf } from './deck-pause.mjs';
import { KIND_REPORT, isOpen, messagesOf } from './items.mjs';
import { landingSpawnOptions } from './landing.mjs';
import { oneLine } from './one-line.mjs';
import { ensureRightAgent } from './right-agents.mjs';
import { ENDS, eventsOf, noteRight, rightsOf } from './rights.mjs';
import { noteDeck } from './store-items.mjs';
import { deckSnapshot } from './store-snapshot.mjs';
import { DeckRefusal, listItems, postItem, resolveItem } from './store.mjs';
import { isPilotName } from '../scripts/pilot-branch.mjs';

/** The log each scratch deck's `off` line went to, so a tick a minute says it once. */
const toldOff = new WeakSet();
const toLog = (line) => console.error(line);

/** The agent a right waits on in each state; in any other state it waits on none. */
const ROLE_OF = Object.freeze({ fixing: 'fix', reading: 'read' });

const MAX_LINE_CHARS = 200;
/** How much of one thing a landing pass said the log keeps. */
const MAX_SAID_CHARS = 500;
/** One landing pass, run by path from the deck's own copy (L3, L6), and how long it may take: the merge's tests may be a full suite. */
const LAND = fileURLToPath(new URL('../scripts/self-right-land.mjs', import.meta.url));
const LANDING_LIMIT_MS = 2 * 3_600_000;
/** How much of a cause a report quotes; a longer one keeps its end, where a log says what failed. */
const MAX_QUOTED_CHARS = 10_000;

/** `text` as a Markdown quote: it is an agent's, a log's or a reporter's, and a report may quote a question but ask none. */
const quoted = (text) => text.slice(-MAX_QUOTED_CHARS).split(/\r?\n/).map((line) => `> ${line}`).join('\n');

const short = (sha) => sha.slice(0, 7);

/**
 * The closing line of a right that ended, and its `case` where another agent must take it on. A reported problem that ends
 * unfixed always carries one: no scan finds it again, as it would a red check.
 */
function endingOf({ cause: { kind, branch, check, text }, round }, events) {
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
function bodyOf({ id, cause, head, worktree }, title, reason) {
  const events = eventsOf(id);
  const landed = events.find((event) => event.type === 'landed');
  // A feature branch takes a fix before its checks, so one that ended otherwise may have left it there.
  const pushed = !isPilotName(cause.branch) && events.some((event) => event.type === 'passed');
  return [
    ...(reason === undefined || title.endsWith(reason) ? [] : ['Why it is a case:', quoted(reason)]),
    `What broke on \`${cause.branch}\`, as it was reported:`,
    quoted(cause.text),
    landed ? `The fix: commit ${short(head)}, on \`${cause.branch}\` as ${short(landed.sha)}.` : head === cause.base ? 'No fix was saved.' : `The fix: commit ${short(head)} on \`fix/self-right-${id}\`, made from ${short(cause.base)}, in \`${worktree}\`.${pushed ? ` It may have been pushed to \`${cause.branch}\` too.` : ''}`,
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
    ended = { type: 'ended', ...endingOf(right, events) };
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

/** The rights whose landing pass this deck started and has not heard end; a pass from before a restart holds its own lock. */
const landing = new Set();

/** Start one pass at landing `right`'s fix unless one runs: a child, so CI, git and the merge's tests never hold the deck (L6). */
function land({ id, repo }, { log, deps: { spawn = spawnChild, env = process.env } }) {
  // Any value at all, as `startLanding` reads it: the one reason to set it is to stop a push.
  if (landing.has(id) || env.PILOT_DECK_NO_LAND) return;
  const child = spawn(process.execPath, [LAND, id], { ...landingSpawnOptions(repo, env), stdio: ['ignore', 'ignore', 'pipe'], timeout: LANDING_LIMIT_MS, windowsHide: true });
  landing.add(id);
  child.stderr?.on('data', (said) => log(`[deck] self-right ${id}: ${oneLine(said, MAX_SAID_CHARS)}`));
  child.once('error', (err) => {
    landing.delete(id);
    log(`[deck] self-right ${id} could not be landed: ${err.message}`);
  });
  child.once('exit', () => landing.delete(id));
}

/** `right`'s next move, if it has one. A paused deck (L7) starts no agent and no landing; one that runs is left to finish. */
function move(right, { paused, log, announce, deps }) {
  if (right.state === 'ended') {
    closeRight(right, { log, announce });
    return;
  }
  if (paused) return;
  if (right.state === 'landing') {
    land(right, { log, deps });
    return;
  }
  const role = ROLE_OF[right.state];
  if (role === undefined) return;
  const { started, why } = ensureRightAgent(right, role, deps);
  if (started) announce('self-right'); // its line in Tickets (S6)
  else if (why !== 'live') log(`[deck] no agent started for self-right ${right.id}: ${why}`);
}

/**
 * One pass over every right. Never throws. On a scratch deck (`scratch`) it does nothing without `PILOT_SELF_RIGHT=1`:
 * a copied store can name the user's real repositories (E14). `announce` is the daemon's `announceChange`; `deps` also carries `ensureRightAgent`'s seams.
 */
export function tickRights({ scratch = false, log = toLog, announce = () => {}, ...deps } = {}) {
  try {
    if (scratch && (deps.env ?? process.env).PILOT_SELF_RIGHT !== '1') {
      if (!toldOff.has(log)) log('[deck] self-right is off on a scratch deck');
      toldOff.add(log);
      return;
    }
    const rights = rightsOf();
    if (rights.length === 0) return;
    const paused = pauseOf(deckSnapshot()) !== null;
    for (const right of rights) {
      try {
        move(right, { paused, log, announce, deps });
      } catch (err) {
        log(`[deck] self-right ${right.id} could not move on: ${err.message}`);
      }
    }
  } catch (err) {
    log(`[deck] the self-rights could not be read: ${err.message}`);
  }
}
