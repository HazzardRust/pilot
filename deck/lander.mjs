/**
 * The standing lander (standing-lander spec 1, 2, 8, 9; L1, L7-L9, L11; A1, A4, A5, A8, A9): the deck, never the
 * pilot, starts one `pilot:pilot-lander` per repository while a signed gate2 is due there, through the one headless
 * start (`deck/headless-start.mjs`). It is called on a Sign off press, on a settled refused landing and on its own
 * lander's exit. Its live record (`deck/store-landers.mjs`) is the claim; a lander that exits three times running
 * with no move is not restarted until the next press, and the pilot gets one `Needs attention:` line.
 */

import os from 'node:os';

import { startHeadless, headlessArgs } from './headless-start.mjs';
import { KIND_CREW_HANDOFF, KIND_GATE2, SIGN_OFF, isOpen, messagesOf, repoKey, sameRepo } from './items.mjs';
import { landerDue } from './landing-replies.mjs';
import { isRunning } from './runs.mjs';
import { readLander, writeLander } from './store-landers.mjs';
import { listItems } from './store.mjs';
import { noteDeck } from './store-items.mjs';
import { PLUGIN_ID } from '../scripts/reach.mjs';

export const LANDER_AGENT = 'pilot:pilot-lander';
/** Its built-ins (L9): no Write, no web, no delegation. */
export const LANDER_TOOLS = 'Read,Grep,Glob,Edit,Bash,Skill';
/** Moveless exits in a row before the deck stops restarting it (A9). */
export const CRASH_CAP = 3;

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
  ...['deck_read', 'deck_reply', 'deck_post', 'deck_status', 'deck_wait'].map(deckTool),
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
const landerSpec = (repo) => ({
  agent: LANDER_AGENT,
  restricted: true,
  tools: LANDER_TOOLS,
  allowedTools: allowFor(repo),
  settings: { enabledPlugins: { [PLUGIN_ID]: true }, permissions: { deny: [...DENY] } },
  settingsFile: settingsFileFor(repo),
  extraEnv: { PILOT_LANDER: '1' },
});

/** The lander's argv (spec 8, §5 L9), after writing its settings under `<home>/.claude/pilot/`. */
export function landerArgs(repo, home = os.homedir()) {
  return headlessArgs(landerSpec(repo), home);
}

/**
 * The brief on its stdin (spec 2, 4): the due gate2 ids oldest first, then any open crew hand-off a lander left in the
 * repository, in fixed words around ids only, so nothing a thread says reaches its prompt.
 */
export function landerBrief(items, repo) {
  const due = landerDue(items, repo);
  const handoffs = (Array.isArray(items) ? items : [])
    .filter((item) => item?.kind === KIND_CREW_HANDOFF && item.author === 'lander' && isOpen(item) && sameRepo(item.repo, repo))
    .map((item) => item.id)
    .filter((id) => ITEM_ID.test(String(id)));
  return [
    `Land these signed gate2s, oldest first: ${due.join(', ')}.`,
    ...(handoffs.length === 0 ? [] : [`Pick up your crew hand-off first: ${handoffs.join(', ')}.`]),
  ].join('\n');
}

/** A lander deck write that changes a landing (A2): its `Resolving`, `Land again` or `Needs attention:` on a gate2. */
const MOVE = /^(Resolving|Land again|Needs attention:)/;

/** A move by the lander in the repository since `since` (A2); the report and `deck_status finished` count once S4 stamps moves. */
const movedSince = (items, repo, since) => items.some((item) => item?.kind === KIND_GATE2 && sameRepo(item.repo, repo)
  && messagesOf(item).some((message) => message?.author === 'lander' && MOVE.test(String(message.text)) && String(message.repliedAt) >= since));

/** A user's Sign off on a due gate2 after `since`: a fresh press, which lifts the crash cap. */
const pressedSince = (items, due, since) => items.some((item) => due.includes(item.id)
  && messagesOf(item).some((message) => message?.from === 'user' && message.text === SIGN_OFF && String(message.repliedAt) > since));

/**
 * Start `repo`'s lander when a signed gate2 is due there and none is live (spec 1, 8): one spawn through
 * `startHeadless`, cwd the repository, the brief on stdin. On its exit the record is cleared, or kept as a crash count
 * when it made no move, and `ensureLander` runs again (L7). Never throws; `started: false` says why.
 */
export function ensureLander(repo, deps = {}) {
  const { now = () => new Date(), alive = isRunning } = deps;
  try {
    const items = listItems();
    const due = landerDue(items, repo);
    if (due.length === 0) return { started: false, why: 'no signed gate2 is due' };
    const record = readLander(repo);
    if (record && alive(record.pid)) return { started: false, why: `lander ${record.pid} is live` };
    const capped = record !== null && record.moveless >= CRASH_CAP;
    if (capped && !pressedSince(items, due, record.startedAt)) return { started: false, why: `the lander exited ${CRASH_CAP} times with no move` };
    const moveless = capped || record === null ? 0 : record.moveless;

    const start = startHeadless({ ...landerSpec(repo), cwd: repo, brief: landerBrief(items, repo) }, deps);
    if (!start.started) {
      // A signed gate2 with no lander is never silent: the refusal goes to the daemon's log.
      console.error(`[deck] no lander started in ${repo}: ${start.why}`);
      return { started: false, why: start.why };
    }
    const { child } = start;
    // Before anything that can throw: an unheard `error` (a `claude` gone since the PATH read) would end the daemon.
    child.on('error', (err) => console.error(`[deck] the lander in ${repo} failed:`, err.message));
    const startedAt = now().toISOString();
    try {
      writeLander(repo, { pid: child.pid, startedAt, lastMoveAt: startedAt, moveless });
    } catch (err) {
      // Unrecorded, it would be a lander no claim knows of, and the next press would start a second: it goes.
      child.kill();
      throw err;
    }
    child.once('exit', () => landerExited(repo, child.pid, deps));
    return { started: true };
  } catch (err) {
    console.error(`[deck] no lander started in ${repo}:`, err.message);
    return { started: false, why: err.message };
  }
}

/** Its exit (L7, A9): a move resets the count and the record goes; a moveless exit counts, and the third says so once. */
function landerExited(repo, pid, deps) {
  try {
    const record = readLander(repo);
    if (record === null || record.pid !== pid) return;
    const items = listItems();
    const moved = record.lastMoveAt > record.startedAt || movedSince(items, repo, record.startedAt);
    const moveless = moved ? 0 : record.moveless + 1;
    if (moveless === 0) writeLander(repo, null);
    else writeLander(repo, { ...record, moveless });
    const [head] = landerDue(items, repo);
    if (moveless >= CRASH_CAP) {
      if (head !== undefined) noteDeck(head, `Needs attention: the lander in ${repo} exited ${CRASH_CAP} times with no move; none restarts until the next Sign off`);
      return;
    }
  } catch (err) {
    // No restart on an unrecorded exit: with no count stored, a restart here could loop unbounded.
    console.error(`[deck] the lander's exit in ${repo} was not recorded:`, err.message);
    return;
  }
  ensureLander(repo, deps);
}
