/**
 * The standing lander (standing-lander spec 1, 2, 8, 9; L1, L7-L9, L11; A1, A4, A5, A8, A9): the deck, never the
 * pilot, starts one `pilot:pilot-lander` per repository while a signed gate2 is due there, through the one headless
 * start (`deck/headless-start.mjs`). It is called on a Sign off press, on a settled refused landing and on its own
 * lander's exit. Its live record (`deck/store-landers.mjs`) is the claim; a lander that exits three times running
 * with no move is not restarted until the next press, and the pilot gets one `Needs attention:` line. One the usage
 * limit refused is no such exit: the next starts when the deck's wait is over (usage-limit-wait spec 4).
 */

import os from 'node:os';

import { EVENT } from '../hooks/lib/deck-events.js';
import { endingOf } from './agent-ending.mjs';
import { startHeadless, headlessArgs } from './headless-start.mjs';
import { held } from './hold-log.mjs';
import { writeTurn } from './write-line.mjs';
import { KIND_CREW_HANDOFF, KIND_GATE2, KIND_REPORT, SIGN_OFF, authorKind, isOpen, messagesOf, repoKey, sameRepo } from './items.mjs';
import { keptWorktree, landerDue } from './landing-replies.mjs';
import { isRunning, repoOf } from './runs.mjs';
import { readLander, writeLander } from './store-landers.mjs';
import { readTable } from './off-main.mjs';
import { deckSnapshot, repliesSince, resolveItem } from './store.mjs';
import { noteDeck } from './store-items.mjs';
import { PLUGIN_ID } from '../scripts/reach.mjs';

const LANDER_AGENT = 'pilot:pilot-lander';
/** Its built-ins (L9): no Write, no web, no delegation. */
const LANDER_TOOLS = 'Read,Grep,Glob,Edit,Bash,Skill';
/** Moveless exits in a row before the deck stops restarting it (A9). */
const CRASH_CAP = 3;

const deckTool = (name) => `mcp__plugin_pilot_deck__${name}`;
/** An item id as the deck mints it: nothing else reaches the brief. */
const ITEM_ID = /^itm_[0-9a-f]{12}$/;

/** A path as a permission rule's absolute form: `//c/Users/x` on win32 (the harness's POSIX form), `//home/x` elsewhere. */
function ruleRoot(dir) {
  // A bracket, brace, paren or glob character would widen or end the rule: such a repository gets no lander.
  // So would anything but a drive path or a POSIX absolute one (a relative path, a share).
  const drive = /^([A-Za-z]):[\\/]/.exec(dir);
  if (typeof dir !== 'string' || /[()[\]{}*?!]/.test(dir) || !(drive || /^\/(?!\/)/.test(dir))) throw new Error(`${dir} cannot be named in an Edit rule`);
  return drive ? `//${drive[1].toLowerCase()}/${dir.slice(3).replace(/\\/g, '/')}` : `/${dir}`;
}

/** The allow list (§5 L9), in order: the deck tools it speaks with, its three `pilot` verbs, edits in this repo's kept land dirs, skills. */
const allowFor = (repo) => [
  ...['deck_read', 'deck_reply', 'deck_post', 'deck_wait'].map(deckTool),
  'Bash(pilot landing *)', 'Bash(pilot checks *)', 'Bash(pilot lander *)',
  `Edit(${ruleRoot(repo)}-land-*/**)`,
  'Skill',
];

/** The deny list (§5 L9): nothing that resolves, tickets, browses, writes whole files, fetches, delegates or pushes. */
const DENY = Object.freeze([
  deckTool('deck_resolve'), deckTool('deck_ticket'), 'mcp__plugin_pilot_chrome-devtools',
  'Write', 'NotebookEdit', 'WebFetch', 'WebSearch', 'Agent', 'SendMessage', 'PowerShell',
  'Bash(git push*)', 'Bash(pilot land)', 'Bash(pilot sync*)',
]);

/** One settings file per repository, since its allow rule names the repository's land dirs: a short stable digest of the key. */
const settingsFileFor = (repo) => {
  let hash = 0;
  for (const char of repoKey(repo)) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0;
  return `lander-${hash.toString(16).padStart(8, '0')}.json`;
};

/** The lander's start spec (spec 8): restricted, the plugin enabled, L9's rules, `PILOT_LANDER=1` for its hooks. */
const landerSpec = (repo, addDirs = []) => ({
  agent: LANDER_AGENT,
  restricted: true,
  outlives: true,
  addDirs,
  tools: LANDER_TOOLS,
  allowedTools: allowFor(repo),
  settings: { enabledPlugins: { [PLUGIN_ID]: true }, permissions: { deny: [...DENY] } },
  settingsFile: settingsFileFor(repo),
  extraEnv: { PILOT_LANDER: '1' },
});

/** The brief's fixed words before a gate2 id whose kept worktree its start added (S9), so the lander can tell a restart that added it. */
export const ADDED_KEPT = 'Kept worktree added to your reach for ';

/**
 * Each due gate2's kept conflict worktree (spec 8 as itm_323219edb19d changed it, L9): its `landing.conflict.dir`
 * when `keptWorktree` still holds it (never the repo, a dir holding it, or a path with a control character); press
 * order, deduped. As `{ id, dir }`, so the brief can name each by its gate2.
 */
function keptOfDue(items, repo) {
  const due = landerDue(items, repo);
  const kept = [];
  for (const id of due) {
    const item = items.find((one) => one?.id === id);
    const dir = keptWorktree(item?.landing?.conflict?.dir, item);
    if (dir === undefined || kept.some((one) => sameRepo(one.dir, dir))) continue;
    kept.push({ id, dir });
  }
  return kept;
}

/** The lander's argv (spec 8, §5 L9), after writing its settings under `<home>/.claude/pilot/`; `addDirs` validated by the caller. */
export function landerArgs(repo, home = os.homedir(), addDirs = []) {
  return headlessArgs(landerSpec(repo, addDirs), home);
}

/** The open crew hand-offs a lander left in `repo`, by id: the ones a start's brief names, and closes once started (fund-F1). */
const handoffsOf = (items, repo) => (Array.isArray(items) ? items : [])
  .filter((item) => item?.kind === KIND_CREW_HANDOFF && item.author === 'lander' && isOpen(item) && sameRepo(item.repo, repo))
  .map((item) => item.id)
  .filter((id) => ITEM_ID.test(String(id)));

/**
 * The brief on its stdin (spec 2, 4): the due gate2 ids oldest first, then any open crew hand-off a lander left in the
 * repository, in fixed words around ids only, so nothing a thread says reaches its prompt.
 */
export function landerBrief(items, repo, kept = keptOfDue(Array.isArray(items) ? items : [], repo)) {
  const due = landerDue(items, repo);
  const handoffs = handoffsOf(items, repo);
  return [
    `Land these signed gate2s, oldest first: ${due.join(', ')}.`,
    ...(handoffs.length === 0 ? [] : [`Pick up your crew hand-off first: ${handoffs.join(', ')}.`]),
    ...kept.map(({ id, dir }) => `${ADDED_KEPT}${id}: ${dir}`),
  ].join('\n');
}

/** A lander deck write that changes a landing (A2): its `Resolving`, `Land again` or `Needs attention:` on a gate2. */
const LANDER_MOVE = /^(Resolving|Land again|Needs attention:)/;

/** A move by the lander in the repository since `since` (A2); its report stamps `lastMoveAt` (`noteLanderMove`). */
const movedSince = (items, repo, since) => items.some((item) => item?.kind === KIND_GATE2 && sameRepo(item.repo, repo)
  && messagesOf(item).some((message) => message?.author === 'lander' && LANDER_MOVE.test(String(message.text)) && String(message.repliedAt) >= since));

/** A user's Sign off on a due gate2 after `since`: a fresh press, which lifts the crash cap. */
const pressedSince = (items, due, since) => items.some((item) => due.includes(item.id)
  && messagesOf(item).some((message) => message?.from === 'user' && message.text === SIGN_OFF && String(message.repliedAt) > since));

/** The landings of `repo`'s gate2s that settled after the lander's start and after `after` (A2; QA-F1, fund-F4). */
const settlesAfter = (items, repo, record, after) => (Array.isArray(items) ? items : [])
  .filter((item) => item?.kind === KIND_GATE2 && sameRepo(item.repo, repo) && ['landed', 'refused'].includes(item.landing?.state)
    && String(item.landing.at ?? '') > record.startedAt && String(item.landing.at ?? '') > after);

/** A message the user or the pilot wrote; the lander's and the deck's own lines are neither. */
const fromUserOrPilot = (message) => message?.from === 'user' || authorKind(message?.author) === 'pilot';

/**
 * Per due gate2 the user or the pilot wrote on after `after`, its id and newest such stamp (landing-fixes A4). A Sign off
 * is left out: it wakes a wait by its `seq`.
 */
const repliesAfter = (items, due, after) => due.flatMap((id) => {
  const at = messagesOf(items.find((item) => item.id === id))
    .filter((message) => fromUserOrPilot(message) && message.text !== SIGN_OFF && String(message.repliedAt ?? '') > after)
    .map((message) => String(message.repliedAt)).sort().at(-1);
  return at === undefined ? [] : [{ id, at }];
});

/**
 * What wakes an idle-ended lander (QA-F2, itm_1e7c335a2cad): since `since`, a landing settled in `repo`, or the user or
 * the pilot said something on a due gate2 (a press, or the answer under a `Needs attention:`).
 */
const newsSince = (items, due, repo, since) => items.some((item) => item?.kind === KIND_GATE2 && sameRepo(item.repo, repo)
  && (String(item.landing?.at ?? '') > since || (due.includes(item.id) && messagesOf(item)
    .some((message) => String(message?.repliedAt ?? '') > since && fromUserOrPilot(message)))));

/** The process list outside a tick that has read it: not read, so a live pid only the list could place is left to the tick (deck-never-blocks L7). */
const notRead = () => {
  throw new Error('the process list was not read');
};

/** The repositories whose lander was asked for and whose pid has not come yet: each has one, so none gets a second. */
const starting = new Set();
/** The start of each repository's last lander whose exit this daemon has counted: its record stays, and is not counted again. */
const counted = new Map();

/** Claim `repo` for the lander `child`, listen for its exit, and close the hand-offs its brief named. Throws, the child ended, when the claim cannot be stored. */
function recordLander(repo, child, { handoffs, ...fields }, deps) {
  try {
    writeLander(repo, { pid: child.pid, ...fields });
  } catch (err) {
    // Unrecorded, it would be a lander no claim knows of, and the next press would start a second: it goes.
    child.kill();
    throw err;
  }
  // This daemon heard it start, so its pid is its own until it exits; `reconcileLanders` leaves its exit to this listener.
  heard.add(child.pid);
  child.once('exit', () => {
    heard.delete(child.pid);
    held('lander:exit', () => landerExited(repo, child.pid, { ...deps, table: undefined })); // a list read for this start is long old by then
  });
  // Its brief named them, so they are handed: no lander resolves, and a ticketless one no settle closes. Closed once
  // the brief is written, not read: a child dead before reading it loses only the resume lines, since its gate2 stays due.
  for (const id of handoffs) {
    try {
      resolveItem(id, `briefed to the lander ${child.pid}`);
    } catch (err) {
      console.error(`[deck] the lander's crew-handoff ${id} left open:`, err.message);
    }
  }
}

/**
 * Start `repo`'s lander when a signed gate2 is due there and none is live (spec 1, 8): one spawn through
 * `startHeadless`, cwd the repository, the brief on stdin. On its exit the record is cleared, or kept as a crash count
 * when it made no move, and `ensureLander` runs again (L7). It is recorded once its pid is known, which `deps.announce`
 * is told; until then the repository is held as starting. Never throws; `started: false` says why.
 */
export function ensureLander(repo, deps = {}) {
  const { now = () => new Date(), alive = isRunning, table = notRead } = deps;
  const key = repoKey(repo);
  if (starting.has(key)) return { started: false, why: 'a lander is starting' };
  try {
    const items = deckSnapshot().items;
    const due = landerDue(items, repo);
    if (due.length === 0) return { started: false, why: 'no signed gate2 is due' };
    const record = readLander(repo);
    // A recorded pid another process now holds is no lander; one the table cannot place is taken for live, never doubled.
    // An idle-ended record's lander is gone by design, so its pid is never asked about.
    if (record && record.idleAt === undefined && landerOwner(record, { alive, table, now: now().getTime() }) !== 'gone') return { started: false, why: `lander ${record.pid} is live` };
    const capped = record !== null && record.moveless >= CRASH_CAP;
    if (capped && !pressedSince(items, due, record.startedAt)) return { started: false, why: `the lander exited ${CRASH_CAP} times with no move` };
    if (record?.idleAt !== undefined && !newsSince(items, due, repo, record.idleAt)) return { started: false, why: 'the lander ended idle and nothing is new' };
    const moveless = capped || record === null ? 0 : record.moveless;

    // Read once, so the argv adds exactly the dirs the brief names.
    const kept = keptOfDue(items, repo);
    const start = startHeadless({ ...landerSpec(repo, kept.map(({ dir }) => dir)), cwd: repo, brief: landerBrief(items, repo, kept) }, deps);
    if (!start.started) {
      // A signed gate2 with no lander is never silent: the refusal goes to the daemon's log, or the wait to the Tickets list.
      if (!start.limited) console.error(`[deck] no lander started in ${repo}: ${start.why}`);
      return { started: false, why: start.why };
    }
    const { child, ending } = start;
    // Dated by the ask, so a reply that comes before the pid is still news to it.
    const startedAt = now().toISOString();
    const handoffs = handoffsOf(items, repo); // the ones its brief names
    const store = () => recordLander(repo, child, { startedAt, lastMoveAt: startedAt, moveless, ending, handoffs }, deps);
    // Before anything that can throw: an unheard `error` (a `claude` gone since the PATH read) would end the daemon.
    child.on('error', (err) => {
      starting.delete(key);
      console.error(`[deck] the lander in ${repo} failed:`, err.message);
    });
    if (child.pid !== undefined) store();
    else {
      starting.add(key);
      child.once('spawn', () => {
        starting.delete(key);
        try {
          store();
          deps.announce?.('lander');
        } catch (err) {
          console.error(`[deck] no lander started in ${repo}:`, err.message);
        }
      });
    }
    return { started: true };
  } catch (err) {
    console.error(`[deck] no lander started in ${repo}:`, err.message);
    return { started: false, why: err.message };
  }
}

/**
 * A Sign off's `ensureLander`, once the press is answered (deck-never-blocks S13). A deck that dies before it runs leaves
 * the signed gate2 due, and the next start's `reconcileLanders` starts the lander, unless its crash count is at the cap.
 * Three turns: the first runs with the press's change notice, before a waiting request is read, the second after one, and
 * the third is `writeTurn`'s, so the start shares no pass with another write (S17).
 * A start closes hand-offs, so it is announced.
 */
export function ensureLanderSoon(repo, announce, ensure = ensureLander) {
  const start = () => {
    try {
      if (held('press:lander', () => ensure(repo, { announce })).started) announce('lander');
    } catch (err) {
      console.error(`[deck] no lander started in ${repo}:`, err);
    }
  };
  setImmediate(() => void writeTurn().then(start));
}

/**
 * Its exit (L7, A9): a move resets the count and the record goes; a moveless exit counts, and the third says so once.
 * An exit at its idle clock is no crash: the record keeps `idleAt`, its idle end, and the next starts only on news since
 * then (QA-F2). The backstop's kill lands past the idle end, so it takes this branch too (L12). One the usage limit
 * refused, read however late, is neither: its record stays as it was, for the next to start on when the wait is over.
 */
function landerExited(repo, pid, deps) {
  try {
    const record = readLander(repo);
    if (record === null || record.pid !== pid) return;
    const items = deckSnapshot().items;
    const moved = record.lastMoveAt > record.startedAt || movedSince(items, repo, record.startedAt);
    const now = (deps.now ?? (() => new Date()))().getTime();
    const folded = withLandingMoves(record, items, repo);
    if (endingOf(record.ending).limited) {
      if (landerDue(items, repo).length === 0) writeLander(repo, null);
      else if (moved && record.moveless !== 0) writeLander(repo, { ...record, moveless: 0 });
    } else if (landerWaitEnd(folded, now) === 0) {
      // Stamped at the idle end its wait reported, not the exit, so a press or reply between the two is news.
      const idleAt = new Date(Date.parse(folded.lastMoveAt) + landerIdleMs()).toISOString();
      writeLander(repo, landerDue(items, repo).length === 0 ? null : { ...record, moveless: moved ? 0 : record.moveless, idleAt });
    } else {
      const moveless = moved ? 0 : record.moveless + 1;
      if (moveless === 0) writeLander(repo, null);
      else writeLander(repo, { ...record, moveless });
      counted.set(repoKey(repo), record.startedAt);
      const [head] = landerDue(items, repo);
      if (moveless >= CRASH_CAP) {
        if (head !== undefined) noteDeck(head, EVENT.landerStopped, `Needs attention: the lander in ${repo} exited ${CRASH_CAP} times with no move; none restarts until the next Sign off`);
        return;
      }
    }
  } catch (err) {
    // No restart on an unrecorded exit: with no count stored, a restart here could loop unbounded.
    console.error(`[deck] the lander's exit in ${repo} was not recorded:`, err.message);
    return;
  }
  ensureLander(repo, deps);
}

/** The pids of the landers this daemon started and whose exit it still listens for. */
const heard = new Set();

/** The idle clock (L3, A2): 55 min after the last move. */
const LANDER_IDLE_MS = 55 * 60_000;
/** The backstop past the idle end: a lander still live then is hung, and its recorded pid is killed. */
const BACKSTOP_MS = 5 * 60_000;

/**
 * The idle clock's length: 55 min, or `PILOT_LANDER_IDLE_MS` under the test env alone (`NODE_ENV=test`), so QA can run
 * the end on a scratch deck and no user's deck is shortened by a stray variable.
 */
export function landerIdleMs(env = process.env) {
  if (env.NODE_ENV !== 'test') return LANDER_IDLE_MS;
  const asked = Number(env.PILOT_LANDER_IDLE_MS);
  return Number.isInteger(asked) && asked > 0 ? asked : LANDER_IDLE_MS;
}

/** Milliseconds until the lander's idle end, `lastMoveAt` + the idle clock; 0 is the end. Pure. */
export function landerWaitEnd(record, now, idleMs = landerIdleMs()) {
  return Math.max(0, Date.parse(record.lastMoveAt) + idleMs - now);
}

/**
 * The record with the deck's landing events folded into `lastMoveAt` (A2): a `landed` or `NOT landed` on a gate2 of its
 * repository since it started is a move, read off the gate2's settled landing, so the store that settles it stamps nothing.
 */
export function withLandingMoves(record, items, repo) {
  const settles = settlesAfter(items, repo, record, record.lastMoveAt).map((item) => String(item.landing.at));
  return settles.length === 0 ? record : { ...record, lastMoveAt: settles.sort().at(-1) };
}

/** A lander move in `repo` at `at` (A2): `lastMoveAt` moves forward, never back; a repository with no record is left alone. `unwritten` is a deck the caller writes. */
export function noteLanderMove(repo, at, unwritten) {
  const record = readLander(repo, unwritten);
  if (record === null || !(at > Date.parse(record.lastMoveAt))) return;
  writeLander(repo, { ...record, lastMoveAt: new Date(at).toISOString() }, unwritten);
}

/** `ensureLander`'s own seams out of a caller's deps, so a store seam of the same name never reaches the lander. */
const landerSeams = ({ now, alive, table, env, claude, spawn, home } = {}) =>
  Object.fromEntries(Object.entries({ now, alive, table, env, claude, spawn, home }).filter(([, value]) => value !== undefined));

/**
 * A lander write the store took that changes a landing (A2) restarts its idle clock: `Resolving`, `Land again` or
 * `Needs attention:` on a gate2, and the closing report's post. Reads and waits never do. The pilot's reply on a gate2
 * (the user's answer under the lander's line) runs `ensureLander`, which wakes an idle-ended one (QA-F2).
 * `unwritten` is the deck a post is about to write, so the report and its move are one write (deck-never-blocks S16).
 */
export function noteLanderWrite(name, args, deps = {}, unwritten = undefined) {
  const kind = authorKind(args?.author);
  if (name === 'deck_reply' && kind === 'pilot') {
    const gate = deckSnapshot().items.find((item) => item.id === args?.id && item.kind === KIND_GATE2);
    if (gate) ensureLander(gate.repo, landerSeams(deps));
    return;
  }
  if (kind !== 'lander') return;
  let repo = typeof args?.repo === 'string' ? repoOf(args.repo) ?? args.repo : undefined;
  if (name === 'deck_reply') {
    const gate = deckSnapshot().items.find((item) => item.id === args?.id && item.kind === KIND_GATE2);
    if (!gate || !LANDER_MOVE.test(String(args?.text))) return;
    repo = gate.repo;
  } else if (!(name === 'deck_post' && args?.kind === KIND_REPORT)) {
    return;
  }
  if (typeof repo === 'string') noteLanderMove(repo, Date.now(), unwritten);
}

/**
 * The lander's `deck_wait` (S4; L3, A2): `{ due, settled, replied, end?, seq }` for `repo`. It returns at once on a Sign off in
 * its repo past `since` (the new id in `due`, `seq` past `since`), on a landing settled since its last move (`settled`,
 * each stamped a move, so told once), on a pilot's or user's reply on a due gate2 no wait has told (`replied`), or at its idle end (`end: 'idle'`; also with no record, since no standing lander
 * waits without one); otherwise at `timeoutMs` with `seq` unmoved. A wait is never a move. `subscribe(fn)` hears the
 * deck's changes and answers its unsubscribe.
 */
export function landerWait({ repo, since, timeoutMs, signal, subscribe, now = Date.now }) {
  const look = () => {
    const items = deckSnapshot().items;
    const due = landerDue(items, repo);
    const record = readLander(repo);
    // Filtered on what a wait has told, not on `lastMoveAt`: a settle the lander's own later move stamped past is still news (QA-F1).
    const settled = record === null ? [] : settlesAfter(items, repo, record, record.toldAt ?? record.startedAt)
      .map((item) => ({ id: item.id, line: String(item.landing.line ?? item.landing.state), at: item.landing.at }));
    const pressed = repliesSince(since, Infinity).replies
      .filter((reply) => reply.kind === KIND_GATE2 && reply.from === 'user' && reply.text === SIGN_OFF && due.includes(reply.itemId));
    const replied = record === null ? [] : repliesAfter(items, due, record.heardAt ?? record.startedAt);
    const left = record === null ? 0 : landerWaitEnd(withLandingMoves(record, items, repo), now());
    const page = { due, settled: settled.map(({ id, line }) => ({ id, line })), replied: replied.map(({ id }) => id), ...(left === 0 ? { end: 'idle' } : {}), seq: Math.max(since, ...pressed.map((reply) => reply.seq)) };
    return { page, woke: left === 0 || settled.length > 0 || replied.length > 0 || pressed.length > 0, left, settled, replied };
  };
  const told = ({ page, settled, replied }) => {
    for (const { at } of settled) noteLanderMove(repo, Date.parse(at));
    const newest = settled.map(({ at }) => String(at)).sort().at(-1);
    const record = newest === undefined ? null : readLander(repo);
    if (record !== null && !((record.toldAt ?? '') >= newest)) writeLander(repo, { ...record, toldAt: newest });
    const heard = replied.map(({ at }) => at).sort().at(-1);
    const unheard = heard === undefined ? null : readLander(repo);
    if (unheard !== null && !((unheard.heardAt ?? '') >= heard)) writeLander(repo, { ...unheard, heardAt: heard });
    return page;
  };
  const first = look();
  if (first.woke) return Promise.resolve(told(first));
  return new Promise((resolve) => {
    let idle;
    let unsubscribe = () => {};
    const safeLook = () => {
      try {
        return look();
      } catch (err) {
        console.error("[deck] a lander's parked wait could not read the store:", err.message);
        return null;
      }
    };
    const settle = (seen) => {
      clearTimeout(timer);
      clearTimeout(idle);
      unsubscribe();
      signal?.removeEventListener('abort', onAbort);
      resolve(told(seen));
    };
    const armIdle = (left) => {
      clearTimeout(idle);
      if (left < timeoutMs) idle = setTimeout(onChange, left);
    };
    const onChange = () => {
      const seen = safeLook();
      if (seen?.woke) settle(seen);
      else if (seen) armIdle(seen.left); // a move while parked moves the end; an early timer looks again
    };
    // The caller is gone: nothing is stamped, so a settle it never read is told to the next wait.
    const onAbort = () => settle({ page: first.page, settled: [], replied: [] });
    const timer = setTimeout(() => settle(safeLook() ?? first), timeoutMs);
    if (signal?.aborted) return onAbort();
    armIdle(first.left);
    unsubscribe = subscribe(onChange);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/** How far a process's start may stand from its record's `startedAt` and still be that lander (as `land-child.mjs`). */
const START_SLACK_MS = 60_000;

/** `processOwner` for a lander, with the pids this daemon listens to. */
const landerOwner = (record, seams) => processOwner(record, { ...seams, heard });

/**
 * Whether the record's pid (`{ pid, startedAt }`) is still the agent it was written for: 'ours' when it is live and the
 * process table puts its start at the record's `startedAt`, 'gone' when it is dead or another process holds the number,
 * 'unknown' when the table cannot be read. A pid in `heard`, whose exit this daemon listens for, is its own without a read.
 */
export function processOwner(record, { alive, table, now, heard }) {
  if (!alive(record.pid)) return 'gone';
  if (heard.has(record.pid)) return 'ours';
  // Read again each tick, never cached: a pid that died and was handed on between two ticks must not pass as the lander.
  let row;
  try {
    row = table().find((p) => p.pid === record.pid);
  } catch {
    return 'unknown';
  }
  // A row with no start (procs reads a missing CreationDate as age 0) places nothing: never a second beside it.
  if (row && !(row.ageS > 0)) return 'unknown';
  return row && Math.abs(now - row.ageS * 1000 - Date.parse(record.startedAt)) <= START_SLACK_MS ? 'ours' : 'gone';
}

/** Whether a tick's own read of the process list is still out. */
let ticking = false;

/**
 * The daemon's start and its 60 s tick (spec 10, A4): one pass with no process list, then, for the repositories whose
 * lander only the list can place, a second over fresh rows (deck-never-blocks L7); a tick is skipped while the last
 * one's read is out (L6). `deps.table` given is one pass over it, in place. `deps.read` answers the rows' promise.
 * Never rejects.
 */
export async function reconcileLanders(deps = {}) {
  const { now = Date.now, table, read = readTable } = deps;
  if (table) return void reconcilePass(deps, now());
  if (ticking) return;
  ticking = true;
  try {
    const unplaced = reconcilePass({ ...deps, table: notRead }, now());
    if (unplaced.length === 0) return;
    const askedAt = now();
    const rows = await read();
    // The rows are dated by the question. Past the slack (the machine slept) they would make a live lander look like another's process.
    if (now() - askedAt > START_SLACK_MS) throw new Error('its rows came too late to judge by');
    reconcilePass({ ...deps, table: () => rows }, askedAt, unplaced);
  } catch (err) {
    console.error('[deck] the process list could not be read; the recorded landers are left as they are:', err?.message ?? err);
  } finally {
    ticking = false;
  }
}

/**
 * One pass of the tick, as at `at`, over the repositories in `only` or all: per repository with a gate2, a live recorded lander is adopted
 * (pid and `startedAt` both match), never doubled; one hung past its idle end plus the backstop is killed by its
 * recorded pid alone, never by name; a dead one whose exit no listener heard (a daemon restart) is counted as its exit
 * was, which starts the next when a gate2 is due. `deps` carries `now` (ms), `alive`, `table` and `kill`, and
 * `ensureLander`'s seams. Answers the repositories whose lander the table could not place. Never throws.
 */
function reconcilePass(deps, at, only) {
  const { now = Date.now, alive = isRunning, table, kill = (pid) => process.kill(pid) } = deps;
  const unplaced = [];
  const startDeps = { ...deps, now: () => new Date(now()) };
  let items;
  try {
    items = deckSnapshot().items;
  } catch (err) {
    console.error('[deck] the landers could not be reconciled:', err.message);
    return unplaced;
  }
  const repos = [];
  for (const item of items) if (item?.kind === KIND_GATE2 && typeof item.repo === 'string' && !repos.some((repo) => sameRepo(repo, item.repo))) repos.push(item.repo);
  for (const repo of only ?? repos) {
    try {
      if (starting.has(repoKey(repo))) continue; // the record is still the last lander's
      const record = readLander(repo);
      // An idle-ended lander's pid is dead by design: `ensureLander` starts the next only on news (QA-F2). So is one whose exit is counted.
      if (record === null || record.idleAt !== undefined || counted.get(repoKey(repo)) === record.startedAt) {
        ensureLander(repo, startDeps);
        continue;
      }
      const owner = landerOwner(record, { alive, table, now: at });
      if (owner === 'unknown') {
        unplaced.push(repo); // never a second, never a kill, on a table that cannot be read
        continue;
      }
      if (owner === 'ours') {
        if (landerWaitEnd(withLandingMoves(record, items, repo), at, landerIdleMs() + BACKSTOP_MS) === 0) {
          console.error(`[deck] the lander ${record.pid} in ${repo} made no move past its idle end: killed`);
          kill(record.pid);
        }
        continue;
      }
      // Its exit is this daemon's own listener's while it listens; a pid no listener holds went unheard.
      if (!heard.has(record.pid)) landerExited(repo, record.pid, startDeps);
    } catch (err) {
      console.error(`[deck] the lander in ${repo} could not be reconciled:`, err.message);
    }
  }
  return unplaced;
}
