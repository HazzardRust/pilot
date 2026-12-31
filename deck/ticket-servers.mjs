/**
 * A ticket's dev servers stop when its work stops (ADR stop-dev-servers). Each minute the deck asks which tickets were
 * landed, closed, parked or paused and not yet dealt with (`dueTickets`, from the store alone), and only then reads the
 * system, off its main thread: `stopServers` ends the servers agents left in those tickets' worktrees, and the ticket
 * gets one quiet line. A process is ended only on four proofs: it listens on a port or is joined to one that does, its
 * folder is in the ticket's worktree, an agent started it, and its start is unchanged.
 */
import fs from 'node:fs';
import path from 'node:path';

import { EVENT } from '../hooks/lib/deck-events.js';
import { pathKey } from '../hooks/lib/platform.js';
import { gitView } from '../scripts/git-view.mjs';
import { parseWorktrees } from '../scripts/worktree-remove.mjs';
import { WORKTREE_LIST, runTrees } from '../scripts/worktrees.mjs';
import { heardSince as heardOnRoster } from './agents.mjs';
import { itemOfKind, namingIn } from './item-index.mjs';
import { KIND_GATE2, KIND_TICKET, KIND_WALKTHROUGH, isLanding, isOpen, isPaused, repoKey, sameRepo, stateOf } from './items.mjs';
import { offMain } from './off-main.mjs';
import { oneLine } from './one-line.mjs';
import { endProcesses, listeningPorts, processFacts } from './process-facts.mjs';
import { isClaude, lineage, pilotProcesses, processTable } from './procs.mjs';
import { goesOn } from './record-ticket.mjs';
import { readDeck, writeDeck } from './store-core.mjs';
import { noteDeck } from './store-items.mjs';
import { deckSnapshot } from './store-snapshot.mjs';

const MINUTE_MS = 60_000;

/** How long none of a ticket's agents must have been at work before its servers stop (A4). */
export const STOPPED_WAIT_MS = Object.freeze({ landed: 0, closed: 0, parked: 10 * MINUTE_MS, paused: 30 * MINUTE_MS });

/** A10: after this many looks that failed the ticket is told, and dealt with. */
const MAX_LOOKS = 3;
const MAX_LINE_CHARS = 4000;

/** `ticket`'s latest stop moment, `{ how, at }`, or null while its work goes on: only four recorded states count (L6). */
function stopOf(ticket, items) {
  if (ticket.mergedInto !== undefined) return null; // its work went on in another ticket
  const landing = namingIn(items, ticket.id).findLast((item) => item?.ticket === ticket.id && item.kind === KIND_GATE2)?.landing;
  if (['queued', 'running'].includes(landing?.state) || (landing?.state !== 'landed' && isLanding(ticket, items))) return null;
  const parked = ['red', 'green'].includes(stateOf(ticket)) && ticket.live !== true;
  const stops = [
    { how: 'landed', at: landing?.state === 'landed' ? landing.at : undefined },
    { how: 'closed', at: isOpen(ticket) ? undefined : ticket.resolvedAt },
    { how: 'parked', at: parked ? ticket.parkedAt : undefined },
    { how: 'paused', at: isPaused(ticket) ? ticket.paused.at : undefined },
  ];
  return stops.filter(({ at }) => typeof at === 'string').sort((a, b) => a.at.localeCompare(b.at)).at(-1) ?? null;
}

/** Each ticket's walkthroughs: whether one is open, which keeps its servers, and when the last one closed, `''` for never. */
function walksOf(items) {
  const walks = new Map();
  for (const item of items) {
    if (item?.kind !== KIND_WALKTHROUGH) continue;
    const { open, closed } = walks.get(item.ticket) ?? { open: false, closed: '' };
    walks.set(item.ticket, isOpen(item) ? { open: true, closed } : { open, closed: later(closed, item.resolvedAt) });
  }
  return walks;
}

const later = (a, b) => (b > a ? b : a);

const pathsOf = (record) => [record.worktree, record.qa?.worktree, ...(record.slices ?? []).map((row) => row.worktree)].filter((dir) => typeof dir === 'string');

/** Whether any agent of `record` is at work, or the record cannot tell: no row a tool wrote, or one with no end. */
function atWork(record, heardSince) {
  const rows = Array.isArray(record.agents) ? record.agents : [];
  return !rows.some((row) => row.id !== undefined) || rows.some((row) => row.end === undefined || (row.id !== undefined && heardSince(row.id, Date.parse(row.end))));
}

/**
 * The tickets whose servers are to stop at `now`: a stop moment, or a walkthrough closed after it, not yet dealt with
 * (`serversStopped`), no walkthrough open and, for a parked or paused one, its wait passed with no agent at work.
 * `quietSince` is the caller's map, ticket id → `{ at, since }`, which this keeps: when each was first seen quiet.
 * A slug that a newer record gives another ticket is that ticket's. `claims` is every path a record names, one list
 * for all the jobs: `stopServers` compares those of every record but the job's own, `record`, with the folders it resolves.
 * `rivals` is each directory where the job's slug is a live run of another ticket: `stopServers` tells whether it is in the same repository.
 */
export function dueTickets(deck, { now, quietSince, heardSince }) {
  const due = [];
  const records = (Array.isArray(deck.records) ? deck.records : []).filter((entry) => entry?.record);
  const recordKey = (repo, slug) => `${repo} ${slug}`;
  /** Whether the work of a record's ticket goes on; with no ticket nothing can tell, so it may. */
  const isLive = (id) => {
    if (id === undefined) return true;
    const ticket = itemOfKind(deck.items, id, KIND_TICKET);
    return ticket !== undefined && goesOn(ticket, deck.items);
  };
  const claims = records.flatMap(({ repo, record }) => pathsOf(record).map((dir) => ({ record: recordKey(repo, record.slug), ticket: record.ticket, live: isLive(record.ticket), dir })));
  const walks = walksOf(deck.items);
  for (const ticket of deck.items) {
    if (ticket?.kind !== KIND_TICKET || typeof ticket.repo !== 'string') continue;
    const walk = walks.get(ticket.id) ?? { open: false, closed: '' };
    // Most tickets are closed and long dealt with: told by their own fields, before any thread is read.
    if (!isOpen(ticket) && ticket.serversStopped >= later(ticket.resolvedAt, walk.closed)) continue;
    const stop = stopOf(ticket, deck.items);
    if (stop === null) {
      quietSince.delete(ticket.id);
      continue;
    }
    const here = records.filter((entry) => entry.repo === repoKey(ticket.repo)).map(({ record }) => record);
    // A record's ticket is whatever `deck_status` said last, so a signed plan, which the user pressed, goes before it.
    const signed = ticket.plan?.slug;
    const mine = here.findLast((record) => record.ticket === ticket.id && (signed === undefined || record.slug === signed));
    if (!mine) continue;
    const wait = STOPPED_WAIT_MS[stop.how];
    if (wait > 0) {
      if (atWork(mine, heardSince)) {
        quietSince.delete(ticket.id);
        continue;
      }
      if (quietSince.get(ticket.id)?.at !== stop.at) quietSince.set(ticket.id, { at: stop.at, since: now });
    }
    // Counted above while a walkthrough is open too: its close then waits only for what is left.
    const at = later(stop.at, walk.closed);
    if (walk.open || ticket.serversStopped >= at || (wait > 0 && now - quietSince.get(ticket.id).since < wait)) continue;
    if (here.some((record) => record.ticket !== ticket.id && record.slug === mine.slug && record.updatedAt > mine.updatedAt)) continue;
    // With no signed plan on either side nothing here can tell whose run it is: `deck_status` is where a record's change of ticket is refused.
    if (deck.items.some((other) => other?.kind === KIND_TICKET && other.id !== ticket.id && other.plan?.slug === mine.slug && sameRepo(other.repo, ticket.repo) && (isOpen(other) || walks.get(other.id)?.open))) continue;
    const rivals = [
      ...records.filter(({ record }) => record.slug === mine.slug && record.ticket !== ticket.id && isLive(record.ticket)).map(({ repo }) => repo),
      ...deck.items.filter((other) => other?.kind === KIND_TICKET && other.id !== ticket.id && other.plan?.slug === mine.slug && goesOn(other, deck.items)).map((other) => repoKey(other.repo)),
    ];
    due.push({ ticket: ticket.id, repo: ticket.repo, slug: mine.slug, paths: [...new Set(pathsOf(mine))], claims, rivals, record: recordKey(repoKey(ticket.repo), mine.slug), stop: at });
  }
  return due;
}

const within = (key, root) => key === root || key.startsWith(root.endsWith(path.sep) ? root : root + path.sep);

/** The key of `real`, a path whose links are resolved already: never resolved again, since a link can be swapped between. */
const keyOf = (real) => pathKey(real, { realpath: (dir) => dir });

/** The worktree entries of the repository whose main checkout is `main`: the key of the path each was given → its folder in the repository. */
function entriesOf(main) {
  const inside = path.join(main, '.git', 'worktrees');
  const home = fs.existsSync(inside) ? inside : path.join(main, 'worktrees'); // a bare repository is its own `.git`
  const entries = new Map();
  for (const name of fs.existsSync(home) ? fs.readdirSync(home) : []) {
    const entry = path.join(home, name);
    const file = path.join(entry, 'gitdir');
    if (fs.existsSync(file)) entries.set(keyOf(path.dirname(path.resolve(entry, fs.readFileSync(file, 'utf8').trim()))), entry);
  }
  return entries;
}

/**
 * The key of the worktree git lists at `dir`, or null when the folder there now is not that one: git follows a link put
 * in its place. Its entry in `entries` was given this very path, and its `.git` file, when it still has one, names that entry.
 */
function listedAt(dir, entries) {
  try {
    const entry = entries.get(keyOf(dir));
    if (entry === undefined) return null;
    if (!fs.existsSync(dir)) return keyOf(dir);
    const at = fs.realpathSync.native(dir);
    const whole = fs.lstatSync(path.join(at, '.git'), { throwIfNoEntry: false });
    return (whole ? pathKey(entryOf(at)) === pathKey(entry) : keyOf(at) === keyOf(dir)) ? keyOf(at) : null;
  } catch {
    return null;
  }
}

/**
 * The key of `dir`, a run record's path that git no longer lists, or null unless it is a leftover of the worktrees of
 * the main checkout `main` (E2): beside it, named after it, and in no repository but by its own old `.git` file. The
 * record alone proves nothing. Read with the links resolved; what cannot be read is no leftover.
 */
function leftoverOf(dir, main) {
  const key = pathKey(dir);
  if (!path.isAbsolute(dir) || path.dirname(key) !== path.dirname(main) || !key.startsWith(`${main}-`)) return null;
  try {
    const at = fs.realpathSync.native(dir);
    for (let up = at; ; up = path.dirname(up)) {
      const mark = fs.lstatSync(path.join(up, '.git'), { throwIfNoEntry: false });
      if (mark && (up !== at || !pointsInto(at, main))) return null;
      if (up === path.dirname(up)) return keyOf(at) === key ? key : null;
    }
  } catch {
    return null;
  }
}

/** The entry of its repository that the `.git` file of worktree `at` names; throws when there is none to read. */
function entryOf(at) {
  const [, named] = /^gitdir: (.+?)\s*$/.exec(fs.readFileSync(path.join(at, '.git'), 'utf8')) ?? [];
  if (named === undefined) throw new Error(`${at} names no repository`);
  return path.resolve(at, named);
}

/** Whether the `.git` file of worktree `at` names one of the worktrees of the checkout `main`; throws when it cannot be read. */
function pointsInto(at, main) {
  const worktrees = path.dirname(entryOf(at));
  // `.git/worktrees` itself goes with the last worktree, so its parent is what is compared.
  return path.basename(worktrees) === 'worktrees' && pathKey(path.dirname(worktrees)) === pathKey(path.join(main, '.git'));
}

/**
 * Whose folder each worktree of `jobs`' repositories is: worktree key → that job's answer, or null for one that is no
 * job's here; the keys of the leftovers among them; and the answers, less the jobs whose worktrees could not be read.
 * What git lists goes by git alone.
 */
function ownersOf(jobs, view) {
  const views = new Map(); // repository → its view, or null once git could not read it
  const answers = [];
  const owners = new Map();
  const mains = new Map(); // answer → its main checkout
  const leftovers = new Set();
  for (const job of jobs) {
    const answer = { job, stopped: [], left: [] };
    try {
      if (views.get(job.repo) === null) continue;
      // With the repository itself gone, nothing says which folders were the ticket's.
      if (fs.existsSync(job.repo)) {
        if (!views.has(job.repo)) {
          views.set(job.repo, null);
          const git = view(job.repo);
          git(WORKTREE_LIST);
          views.set(job.repo, git);
        }
        const git = views.get(job.repo);
        const all = parseWorktrees(git(WORKTREE_LIST)).map((tree) => pathKey(tree.path)); // the main checkout first
        for (const key of all) if (!owners.has(key)) owners.set(key, null);
        // A live run of another ticket has this slug in this repository, filed under whichever of its folders: every worktree is that run's.
        const isRival = job.rivals.some((dir) => !fs.existsSync(dir) || all.some((root) => within(dir, root)));
        if (!isRival) {
          const entries = entriesOf(all[0]);
          const paths = job.paths.map((dir) => pathKey(dir));
          const own = runTrees(job.repo, job.slug, git)
            .filter((tree) => tree.by !== 'name' || paths.includes(pathKey(tree.path))) // a branch's name alone may be the user's own
            .map((tree) => listedAt(tree.path, entries))
            // Never one git lists twice, whose folder is another's, nor one that holds the main checkout, nor a live ticket's by its record.
            .filter((key) => key !== null && all.indexOf(key) === all.lastIndexOf(key) && !within(all[0], key))
            .filter((key) => !job.claims.some((claim) => claim.live && claim.ticket !== job.ticket && pathKey(claim.dir) === key));
          for (const key of own) owners.set(key, owners.get(key) ?? answer);
          mains.set(answer, all[0]);
        }
      }
    } catch (err) {
      console.error(`[deck] the worktrees of ${job.ticket} could not be read:`, err?.message ?? err);
      continue;
    }
    answers.push(answer);
  }
  // After every list, so a leftover never takes what git gives, or gives to nobody here.
  for (const [answer, main] of mains) {
    const { record, paths, claims } = answer.job;
    for (const key of paths.map((dir) => leftoverOf(dir, main))) {
      if (key === null || owners.has(key) || claims.some((claim) => claim.record !== record && pathKey(claim.dir) === key)) continue;
      owners.set(key, answer);
      leftovers.add(key);
    }
  }
  return { answers, owners, leftovers };
}

/**
 * Whether another worktree lies between `key` and the worktree `root` that holds it, which may be another ticket's (E7);
 * in a `leftover` any repository. A clone or a submodule in a worktree git lists is the ticket's. What cannot be read may be one.
 */
function nestedIn(key, root, leftover) {
  try {
    for (let at = key; at !== root; at = path.dirname(at)) {
      const mark = fs.lstatSync(path.join(at, '.git'), { throwIfNoEntry: false });
      if (mark && (leftover || (mark.isFile() && path.basename(path.dirname(entryOf(at))) === 'worktrees'))) return true;
    }
    return false;
  } catch {
    return true;
  }
}

/** Programs never stopped, nor crossed (A9): browsers, editors, the desktop. A name too many leaves a server on; one too few ends the user's window. */
const APPS = new RegExp(`^(?:${[
  'chrome', 'google-chrome.*', 'chrom(?:e|ium)[-_].*', 'chromium', 'headless[-_]shell', 'msedge', 'msedgewebview2', 'microsoft-edge.*', 'firefox.*', 'brave.*',
  'opera', 'vivaldi.*', 'safari', 'webkit.*', 'minibrowser', 'iexplore', 'explorer', 'electron', 'rune', 'pilot-deck.*',
  'code', 'code-.*', 'codium', 'cursor', 'windsurf', 'zed', 'devenv', 'rider.*', 'idea.*', 'webstorm.*', 'phpstorm.*', 'pycharm.*', 'goland.*', 'clion.*', 'rubymine.*',
  'sublime_text', 'subl', 'notepad.*', 'atom', 'n?vim?', 'gvim', 'emacs.*', 'nano', 'helix', 'hx',
].join('|')})(?:\\.exe)?$`, 'i');
/** An editor's own server runs as node; a macOS program is told by its bundle, but for Python, which runs from one. */
const APP_COMMAND = /[\\/]\.(?:vscode|cursor|windsurf)-server[\\/]|(?<!Python)\.app\/Contents\//;
/** Pilot's own programs as node runs them. */
const PILOT_PROGRAM = /(?:^|[\\/\s"])(?:bin[\\/]pilot|launcher|deck[\\/](?:daemon|client))\.mjs(?=["\s]|$)/;
/** A leashed deck is a scratch one, which its starter ends: the one pilot program that is a server like any other. */
const SCRATCH_DECK = /deck[\\/]daemon\.mjs"?\s(?:.*\s)?--leash\s/;

const ABOVE = 'this deck runs under it';

/** pid → why that process is never stopped nor crossed, `'claude'` for a Claude session; absent for any other. */
function keptIn(table, self) {
  const kept = new Map([...lineage(table, self)].map((pid) => [pid, ABOVE]));
  const pilots = new Set(pilotProcesses(table, { userDeckPid: undefined }).map((row) => row.pid));
  for (const p of table) {
    if ((pilots.has(p.pid) || (/^node(\.exe)?$/i.test(p.name) && PILOT_PROGRAM.test(p.command))) && !SCRATCH_DECK.test(p.command)) kept.set(p.pid, 'it is part of pilot');
    if (APPS.test(p.name) || APP_COMMAND.test(p.command)) kept.set(p.pid, 'it is a browser or an editor');
    if (isClaude(p)) kept.set(p.pid, 'claude');
  }
  return kept;
}

const programOf = (row) => row.name.replace(/\.exe$/i, '');

/** Why a listener under a browser, an editor or a pilot program is left; undefined when a Claude session, or none of them, is nearest above it. */
function underKept(pid, { byPid, kept, facts }) {
  const seen = new Set([pid]);
  for (let at = pid, up = byPid.get(pid).ppid; byPid.has(up) && !seen.has(up); at = up, up = byPid.get(up).ppid) {
    // Windows reuses a dead parent's number: a process that began later is no parent. One that cannot be read may be.
    if (facts.get(up)?.started > facts.get(at)?.started) return undefined;
    if (kept.has(up) && kept.get(up) !== ABOVE) return kept.get(up) === 'claude' ? undefined : `it runs under ${programOf(byPid.get(up))}, which is never stopped`;
    seen.add(up);
  }
  return undefined;
}

/** The answer whose worktree `command` names, for a server whose folder the system will not tell (E4). */
function namedIn(command, roots, owners) {
  const slashed = (text) => text.replaceAll('\\', '/').toLowerCase();
  const said = slashed(command);
  return owners.get(roots.find((root) => said.includes(`${slashed(root)}/`)));
}

/** One job's answer as the ticket is told it. */
function lineOf({ job, stopped, left }) {
  const parts = [...stopped.map((each) => `stopped ${each}`), ...left.map((each) => `left ${each}`)];
  return { ticket: job.ticket, stop: job.stop, line: parts.length ? oneLine(`Dev servers: ${parts.join('; ')}`, MAX_LINE_CHARS) : null };
}

/**
 * Ends the servers `jobs`, `dueTickets`' rows, left behind, and answers each one's `{ ticket, stop, line }`, `line`
 * null when nothing was found. Each process is ended alone, on its own proofs, and whatever lacks one is left (L4, L5).
 * One job off the deck's main thread; throws when a list cannot be read, and leaves out a job whose worktrees cannot.
 */
export function stopServers(jobs, deps = {}) {
  const { table: read = processTable, ports: listening = listeningPorts, facts: ask = processFacts, end = endProcesses, self = process.pid, view = gitView } = deps;
  const { answers, owners, leftovers } = ownersOf(jobs, view);
  const roots = [...owners.keys()].sort((a, b) => b.length - a.length); // the innermost first
  if (![...owners.values()].some(Boolean)) return answers.map(lineOf);

  // The starts first: a pid reused before its port and name are read has another start by the stop, and is left.
  const facts = ask(read().map((p) => p.pid));
  const ports = listening();
  const table = read();
  const byPid = new Map(table.map((p) => [p.pid, p]));
  const kept = keptIn(table, self);
  /** The innermost worktree that holds `pid`'s folder. */
  const rootOf = (pid) => {
    const key = pathKey(facts.get(pid).dir);
    return roots.find((root) => within(key, root));
  };
  const ownerOf = (pid) => owners.get(rootOf(pid));
  const nested = (pid) => nestedIn(pathKey(facts.get(pid).dir), rootOf(pid), leftovers.has(rootOf(pid)));
  const passes = (pid, owner) => facts.get(pid)?.byAgent === true && ownerOf(pid) === owner && !kept.has(pid) && !nested(pid);
  const joined = (parent, child) => facts.get(parent)?.started <= facts.get(child)?.started;

  const sets = new Map(); // the top of a server's set → { owner, pids, listeners }
  for (const [pid, open] of ports) {
    const row = byPid.get(pid);
    if (!row || kept.get(pid) === 'claude') continue;
    const what = `${programOf(row)} on port${open.length > 1 ? 's' : ''} ${open.join(', ')}`;
    if (!facts.has(pid)) {
      namedIn(row.command, roots, owners)?.left.push(`${what}: its folder could not be read`);
      continue;
    }
    const owner = ownerOf(pid);
    if (!owner) continue;
    const why = kept.get(pid) ?? (!facts.get(pid).byAgent ? 'you started it' : nested(pid) ? 'it is in another repository' : underKept(pid, { byPid, kept, facts }));
    if (why) {
      owner.left.push(`${what}: ${why}`);
      continue;
    }
    let top = pid;
    const climbed = new Set([pid]);
    for (let up = row.ppid; byPid.has(up) && !climbed.has(up) && passes(up, owner) && joined(up, top); up = byPid.get(up).ppid) {
      climbed.add(up);
      top = up;
    }
    if (!sets.has(top)) {
      // Parents first, so none starts a child again.
      const pids = new Set([top]);
      for (const each of pids) for (const child of table) if (child.ppid === each && passes(child.pid, owner) && joined(each, child.pid)) pids.add(child.pid);
      sets.set(top, { owner, pids, listeners: new Map() });
    }
    sets.get(top).listeners.set(pid, what);
  }

  const how = end([...new Set([...sets.values()].flatMap(({ pids }) => [...pids]))].map((pid) => ({ pid, started: facts.get(pid).started })));
  const refused = (pid) => (['ended', 'gone'].includes(how.get(pid)) ? null : (how.get(pid) ?? 'the system gave no answer'));
  for (const { owner, pids, listeners } of sets.values()) {
    const ended = [...pids].some((pid) => how.get(pid) === 'ended'); // all gone before the stop: nothing was stopped here
    for (const pid of pids) {
      const what = listeners.get(pid);
      if (refused(pid)) owner.left.push(`${what ?? `${programOf(byPid.get(pid))}, process ${pid}`}: ${refused(pid)}`);
      else if (what && ended) owner.stopped.push(`${what} in ${facts.get(pid).dir}`);
    }
  }
  return answers.map(lineOf);
}

/** This deck's memory between passes: a restarted deck counts the quiet time again. */
const memory = { running: false, quietSince: new Map(), looks: new Map() };

/**
 * One pass, at the deck's start and each minute: the tickets due, one job for all of them, then one write that marks each
 * dealt with and tells it. Nothing due starts no process. One at a time; never rejects. A scratch deck, whose store may
 * be a copy of the real one, does none of it without `PILOT_STOP_SERVERS=1` (A7).
 */
export async function tickServers({ scratch, env = process.env, announce = () => {}, now = Date.now, heardSince = heardOnRoster, stop = (jobs) => offMain('./ticket-servers.mjs', 'stopServers', jobs), state = memory }) {
  if (state.running || (scratch && env.PILOT_STOP_SERVERS !== '1')) return;
  state.running = true;
  try {
    const jobs = dueTickets(deckSnapshot(), { now: now(), quietSince: state.quietSince, heardSince });
    if (jobs.length === 0) return;
    let answers = [];
    let unread = 'the process list';
    try {
      answers = await stop(jobs);
      unread = "this ticket's worktrees";
    } catch (err) {
      console.error('[deck] the servers of stopped tickets could not be read:', oneLine(err?.message ?? err, 300));
    }
    const done = [];
    for (const job of jobs) {
      const answer = answers.find((each) => each.ticket === job.ticket);
      const key = `${job.ticket} ${job.stop}`;
      const looks = (state.looks.get(key) ?? 0) + 1;
      if (!answer && looks < MAX_LOOKS) {
        state.looks.set(key, looks);
        continue;
      }
      state.looks.delete(key);
      done.push(answer ?? { ...job, line: `could not read ${unread}, so no server was stopped` });
    }
    if (done.length === 0) return;
    const deck = readDeck();
    let told = false;
    for (const { ticket: id, stop: at, line } of done) {
      const ticket = deck.items.find((item) => item.id === id);
      if (!ticket) continue; // archived or removed meanwhile
      ticket.serversStopped = at;
      if (!line) continue;
      noteDeck(id, EVENT.serversStopped, line, deck);
      told = true;
    }
    writeDeck(deck);
    if (told) announce('servers-stopped');
  } catch (err) {
    console.error('[deck] the servers of stopped tickets were not looked at:', oneLine(err?.message ?? err, 300));
  } finally {
    state.running = false;
  }
}
