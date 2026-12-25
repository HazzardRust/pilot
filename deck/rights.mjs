/**
 * Rights (self-right §4, L4): one self-right from its cause to its end, kept as an append-only event log at
 * `<store>/rights/<id>/events.jsonl`, never in `deck.json`: the commands and children append to it, and the deck
 * reads it. `openRight` runs git, so only a command or a child calls it, never the deck's own thread (L6).
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { takeSlot } from '../scripts/gate-slots.mjs';
import { firstLine, git, isPilotName } from '../scripts/pilot-branch.mjs';
import { sameRepo } from './items.mjs';
import { isSlug } from './runs.mjs';
import { storeDir } from './store-dir.mjs';

/** A right's id: nothing else names a directory here, a branch or a brief's fence. */
const RIGHT_ID = /^[0-9a-f]{12}$/;
const FULL_SHA = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;

const rightsDir = () => path.join(storeDir(), 'rights');
/** The scan's files, one per re-run asked for. */
export const rerunsDir = () => path.join(rightsDir(), 'reruns');
/** How long a reported right and a re-run's file stay: they are what stops a second right on one commit. */
const KEEP_MS = 30 * 24 * 3_600_000;

/** `id`'s log; throws on anything but an id, so no caller's text walks out of the store. */
function logOf(id) {
  if (!RIGHT_ID.test(String(id))) throw new Error(`${JSON.stringify(id)} is not a right's id`);
  return path.join(rightsDir(), id, 'events.jsonl');
}

/** Whether a right may fix `branch`: the pilot branch or a `feat/<slug>`, so no cause names main or a git option. */
export const isRightBranch = (branch) => isPilotName(branch) || (typeof branch === 'string' && branch.startsWith('feat/') && isSlug(branch.slice('feat/'.length)));

/** Why `cause` starts nothing, or null. */
function causeRefusal(cause) {
  if (!['check', 'problem'].includes(cause?.kind)) return 'a cause is a check or a problem';
  if (!isRightBranch(cause.branch)) return `${JSON.stringify(cause.branch)} is neither the pilot branch nor a feat/<slug>`;
  if (!FULL_SHA.test(String(cause.base))) return `${JSON.stringify(cause.base)} is not a full sha`;
  if (typeof cause.text !== 'string' || cause.text.trim() === '') return 'the cause has no text';
  return null;
}

/** How long one opening waits for another, which adds one worktree. */
const OPENING_WAIT_MS = 120_000;

const makeWorktree = ({ repo, worktree, branch, base }) => git(repo, 'worktree', 'add', '-q', '-b', branch, worktree, base);

/**
 * Open a right on `cause` in `repo`: its worktree beside the repository, on a new `fix/self-right-<id>` at the cause's
 * base, then its `opened` event. `{ refused }` with nothing written while the branch has a running right (spec 11),
 * on a cause off its shape, and when the worktree cannot be made. `addWorktree` is a test's stand-in for git.
 */
export function openRight(repo, cause, { addWorktree = makeWorktree } = {}) {
  const why = causeRefusal(cause);
  if (why) return { refused: why };
  // One opening at a time: two at the same instant would each see the branch free.
  const { release } = takeSlot({ dir: path.join(rightsDir(), 'opening'), slots: 1, cwd: repo, env: {}, wait: OPENING_WAIT_MS, label: 'another self-right is opening' });
  try {
    return openAlone(repo, cause, addWorktree);
  } finally {
    release();
  }
}

/** `openRight` once its cause is sound and no other opening runs. */
function openAlone(repo, cause, addWorktree) {
  const running = rightsOf(repo).find((right) => right.state !== 'ended' && right.cause.branch === cause.branch);
  if (running) return { refused: `${cause.branch} has a running self-right, ${running.id}` };
  const id = crypto.randomBytes(6).toString('hex');
  const worktree = path.resolve(`${repo}-right-${id}`);
  try {
    addWorktree({ repo, worktree, branch: `fix/self-right-${id}`, base: cause.base });
  } catch (err) {
    return { refused: `no worktree for ${cause.branch}: ${firstLine(err)}` };
  }
  fs.mkdirSync(path.dirname(logOf(id)), { recursive: true });
  noteRight(id, { type: 'opened', repo, cause, worktree });
  return { id };
}

/**
 * A right that ends as it opens, so it never has an agent or a worktree: `ending` is its `ended` event's `line`, and
 * `case` where the analyst takes it on. One append holds both events, since the deck's tick may read at any moment.
 */
export function endedRight(repo, cause, ending) {
  const why = causeRefusal(cause);
  if (why) throw new Error(why);
  const id = crypto.randomBytes(6).toString('hex');
  fs.mkdirSync(path.dirname(logOf(id)), { recursive: true });
  append(id, [{ type: 'opened', repo, cause }, { type: 'ended', ...ending }]);
}

/** Append one event to `id`'s log. */
export const noteRight = (id, event) => append(id, [event]);

/** The newline before the events keeps them whole after a line a crash tore. */
function append(id, events) {
  const at = new Date().toISOString();
  fs.appendFileSync(logOf(id), `\n${events.map((event) => `${JSON.stringify({ at, ...event })}\n`).join('')}`, { mode: 0o600 });
}

/** `id`'s events, oldest first; [] with no log. A line that is no JSON is a torn append and is skipped. */
export function eventsOf(id) {
  let text;
  try {
    text = fs.readFileSync(logOf(id), 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
  return text.split('\n').filter(Boolean).flatMap((line) => {
    try {
      return [JSON.parse(line)];
    } catch {
      return [];
    }
  });
}

/** The events that end a right: `ended` holds its closing line, and each other says how it ended. */
export const ENDS = new Set(['over', 'refused', 'stopped', 'landed', 'moved', 'spent', 'ended']);
/** The state each event moves a right to; any other, an agent's start among them, moves nothing. */
const MOVES = Object.freeze({ opened: 'fixing', done: 'reading', passed: 'landing', red: 'fixing' });

/** A right's state from its events. Pure. An end is final; else the last event that moves the state decides. */
export function rightState(events) {
  if (events.some(({ type }) => ENDS.has(type))) return 'ended';
  return MOVES[events.findLast(({ type }) => Object.hasOwn(MOVES, type))?.type] ?? 'fixing';
}

/** The rights of `repo`, or every one when it is undefined. A right that cannot be read is logged and left out. */
export function rightsOf(repo) {
  let ids;
  try {
    ids = fs.readdirSync(rightsDir()).filter((name) => RIGHT_ID.test(name));
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
  return ids.flatMap((id) => {
    try {
      const events = eventsOf(id);
      const [opened] = events;
      if (opened?.type !== 'opened' || (repo !== undefined && !sameRepo(opened.repo, repo))) return [];
      const head = events.findLast((event) => event.head !== undefined)?.head ?? opened.cause.base;
      const { at: movedAt } = events.findLast(({ type }) => Object.hasOwn(MOVES, type));
      // The last word on the head is the fresh tree's, so nothing was saved since it was made.
      const fresh = events.findLast((event) => event.head !== undefined)?.type === 'fresh';
      const cleared = events.some(({ type }) => type === 'cleared');
      const round = 1 + events.filter(({ type }) => type === 'red').length;
      return [{ id, repo: opened.repo, cause: opened.cause, state: rightState(events), round, worktree: opened.worktree, head, movedAt, fresh, cleared }];
    } catch (err) {
      console.error(`[deck] self-right ${id} could not be read:`, err.message);
      return [];
    }
  });
}

/** Whether `right` waits on a pass of `self-right-land.mjs`: its landing, its reader's fresh tree, or the clearing after its end. */
export const needsPass = ({ state, worktree, fresh, cleared }) => state === 'landing' || (state === 'reading' && !fresh) || (state === 'ended' && worktree !== undefined && !cleared);

/** Remove each right reported over 30 days before `now` (ms), and each re-run's file as old. What will not go is logged, and left. */
export function dropOldRights(now) {
  const drop = (dir, sinceOf) => {
    for (const name of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
      try {
        if (now - sinceOf(name) > KEEP_MS) fs.rmSync(path.join(dir, name), { recursive: true, force: true });
      } catch (err) {
        console.error(`[deck] ${path.join(dir, name)} could not be dropped:`, err.message);
      }
    }
  };
  // No report yet is no date, and nothing is older than that.
  drop(rightsDir(), (name) => (RIGHT_ID.test(name) ? Date.parse(eventsOf(name).find(({ type }) => type === 'posted')?.at) : NaN));
  drop(rerunsDir(), (name) => fs.statSync(path.join(rerunsDir(), name)).mtimeMs);
}

/** How many rights are running, on any repository: each keeps the deck up. A store that cannot be read counts none. */
export function rightsRunning() {
  try {
    return rightsOf().filter((right) => right.state !== 'ended').length;
  } catch (err) {
    console.error('[deck] the running self-rights could not be counted:', err.message);
    return 0;
  }
}
