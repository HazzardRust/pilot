/**
 * Who is live in each deck (spec 9; L7, L8, L9, A1, A2, ADR 0024).
 *
 * Every other thing the deck knows was declared to it: a session registers, a
 * pilot posts an item, a tool writes a table. An agent declares nothing. It is
 * spawned by another agent, it may be killed, and a killed agent cannot
 * deregister itself — so a roster built on arrivals and departures accumulates
 * ghosts of exactly the agents the user most wants to stop seeing. This one is
 * built on evidence instead: `hooks/agent-roster.js` reports a tool call, and
 * an agent is live while one of those is less than `ROSTER_WINDOW_MS` old.
 *
 * It lives in memory and never in `deck.json` (L7). There is one daemon on this
 * machine (ADR 0005), so there is one roster; it means nothing across a restart,
 * because the agents it described died with the process that was watching them;
 * and a heartbeat per tool call would otherwise be a write per tool call on the
 * one file the daemon guards.
 *
 * The page is told only when *membership* changes (L9) — an agent arriving or
 * an agent going stale — and never on the heartbeats in between, which would
 * redraw every open page every few seconds for news that nothing had changed.
 * That rule is why the announcing lives here rather than at the route: both
 * halves of it are in this file, and the route only knows that it reported
 * something.
 *
 * Like `items.mjs`, `status.mjs` and `tabs.mjs` this module opens no socket, and
 * reads no file but a worktree's `.git` marker, through `repoOf`. Unlike them it
 * remembers: it is the one piece of deck state that is not the store's.
 */

import { OWNER_KINDS, authorKind } from './items.mjs';
import { isYellowCrew } from './lane-ticket.mjs';
import { repoKey, repoOf } from './runs.mjs';

/**
 * A1: activity inside this window means at work, for `quietAt` and the idle
 * rules that read it. The roster's own window is `ROSTER_WINDOW_MS` below
 * (wait-notices L2): an agent thinking for longer than that with no tool call
 * reads as gone and comes back on its next call; shorter flickers, longer keeps
 * ghosts.
 */
export const LIVE_WINDOW_MS = 90_000;

/**
 * Roster liveness only (wait-notices L2, ADR 0245): a tool call inside this window keeps an agent
 * on the roster. It is `MAX_POLL_MS` plus 30 s, so an agent waiting in 2-minute rounds stays on
 * the roster between its polls instead of leaving and rejoining every round. The idle rules keep
 * `LIVE_WINDOW_MS`.
 */
export const ROSTER_WINDOW_MS = 150_000;

/** A last release is announced this late, unless the kind is held again first (wait-notices L3). */
export const RELEASE_GRACE_MS = 10_000;

/**
 * An id and a type are short names, and both arrive from outside the daemon on
 * a loopback port anything on this machine may write to (A6). The type is drawn
 * on the page, so it is held to the shape an agent type actually has as well as
 * to a length — the same rule `hooks/context-size-guard.js` applies to the same
 * field for the same reason, read from the other end of the wire.
 */
const MAX_ID_CHARS = 64;
const MAX_TYPE_CHARS = 60;
const MAX_CWD_CHARS = 4096;
// One optional `:`-separated segment, so a type like `pilot:pilot-implementer`
// — a plugin's crew naming its own agent — is still a plain name.
const PLAIN_NAME = /^[A-Za-z0-9][A-Za-z0-9 _.-]*(?::[A-Za-z0-9][A-Za-z0-9 _.-]*)?$/;

/** Whether `value` has an agent type's shape and length, untrimmed: what `/api/tickets?agent=` is held to. */
export const isAgentType = (value) => typeof value === 'string' && value.length <= MAX_TYPE_CHARS && PLAIN_NAME.test(value);

/**
 * What a malformed type draws as instead of costing the agent its row. Unlike
 * `agentId` and `cwd` — load-bearing, and still refused outright — a type is
 * only ever drawn on the page (A2), so the worst a bad one can do is read
 * ugly, and it reads as this instead.
 */
const UNKNOWN_TYPE = 'an agent';

/** A heartbeat the deck will not take. `deck/server.mjs` answers it as a refusal. */
export class AgentRefusal extends Error {
  constructor(message) {
    super(message);
    this.name = 'AgentRefusal';
  }
}

/**
 * How many agents the deck will hold live at once, across every deck on the
 * machine. The window bounds this roster in ordinary use — what is in it is what
 * called a tool in the last 150 seconds, which is single figures — but the
 * window is a *rate* limit and not a size one, and anything on this machine may
 * post to the port (A6). Without a count, a local process reporting a fresh id
 * in a loop grows the map for as long as it keeps going. Everything else the
 * deck holds is capped for this reason (`MAX_RUNS`); this is the same cap in
 * the place the same argument applies.
 *
 * Refused rather than evicted, which is where it differs from the store's two:
 * an eviction would let a flood of invented ids push the agents that are really
 * working off the panel, and the panel is the whole point. A refusal costs a
 * genuinely new agent its row until the junk ages out, and it ages out by
 * itself.
 */
export const MAX_AGENTS = 200;

/**
 * The roster: one entry per deck, keyed the way every other path in the deck is
 * keyed (`repoKey`), holding one entry per agent id.
 */
const decks = new Map();

/** How many the roster is holding, swept or not — what `MAX_AGENTS` bounds. */
function rosterSize() {
  let count = 0;
  for (const agents of decks.values()) count += agents.size;
  return count;
}

/** The last heartbeat the roster took, from any agent, or null: it outlives the sweep (stay-awake A1). */
let heardAt = null;

/** When any agent was last heard, as ms, or null when none has been since the start. */
export const lastHeardAt = () => heardAt;

/** Whether agent `agentId` is on the roster and was last heard after `at`, in ms: at work again after its recorded end. */
export function heardSince(agentId, at) {
  return [...decks.values()].some((agents) => agents.get(agentId)?.lastSeen > at);
}

/** Who to tell when membership changes. The daemon sets this; a test may too. */
let announce = () => {};

/** The one pending departure, or null. Departures are a clock, not an event. */
let sweeping = null;

/**
 * What the daemon does when the roster changes: announce it to the pages, the
 * same way it announces a write. A listener rather than an import of
 * `server.mjs`, which imports this. It is called with its source: `roster-join`,
 * `roster-leave`, `wait-hold`, `wait-release` (press-read-once S2) or `crew-release` (idle-nag-wait).
 */
export function watchAgents(listener) {
  announce = listener;
}

const isLive = (agent, now) => now - agent.lastSeen < ROSTER_WINDOW_MS;

function plainName(value, limit, what) {
  const name = typeof value === 'string' ? value.trim() : '';
  // Shape first, length second: clipping before the test would cut a hostile
  // value down to a well-formed-looking prefix and put *that* on the page.
  if (name === '' || !PLAIN_NAME.test(name) || name.length > limit) {
    throw new AgentRefusal(`${what} must be a name of up to ${limit} plain characters`);
  }
  return name;
}

function directory(value) {
  const cwd = typeof value === 'string' ? value.trim() : '';
  if (cwd === '' || cwd.length > MAX_CWD_CHARS) {
    throw new AgentRefusal('cwd must be the directory the agent is working in');
  }
  return cwd;
}

/** A type that fails the shape check does not cost the agent its heartbeat. */
function agentTypeOf(value) {
  try {
    return plainName(value, MAX_TYPE_CHARS, 'agentType');
  } catch (err) {
    return UNKNOWN_TYPE;
  }
}

/**
 * One heartbeat. Answers whether it changed who is live — an agent arriving, or
 * one coming back after it had gone stale — which is the only thing the page is
 * told about (L9).
 *
 * `since` is when the agent joined and does not move while it stays, because
 * what the panel says is how long it has been live and not how recently it
 * called a tool (A2). An agent that goes stale and returns is a new arrival and
 * says so: its previous span ended when the deck stopped seeing it.
 *
 * The type comes off whichever heartbeat is in hand, arrival or not, because an
 * agent's type does not change under its id — keeping the first one and
 * comparing would be code for a case that cannot arise.
 */
export function noteAgent(heartbeat, now = Date.now()) {
  const agentId = plainName(heartbeat.agentId, MAX_ID_CHARS, 'agentId');
  const agentType = agentTypeOf(heartbeat.agentType);
  const key = repoKey(directory(heartbeat.cwd));

  const agents = decks.get(key) ?? new Map();
  const held = agents.get(agentId);
  // A heartbeat from somebody the roster already holds costs it no room, so the
  // cap is asked about strangers only: a real agent reporting every thirty
  // seconds is never turned away by a flood it is not part of.
  if (held === undefined && rosterSize() >= MAX_AGENTS) {
    throw new AgentRefusal(`the deck holds ${MAX_AGENTS} live agents at once and no more`);
  }
  const joined = held === undefined || !isLive(held, now);
  agents.set(agentId, { agentType, since: joined ? now : held.since, lastSeen: now });
  decks.set(key, agents);
  heardAt = Math.max(heardAt ?? now, now);

  // Activity counts for the repository a worktree belongs to, which is where its threads are.
  noteActive({ cwd: repoOf(key) ?? key, kind: authorKind(heartbeat.agentType) }, now);
  noteCrew(agentType, repoOf(key) ?? key, now);
  if (joined) announce('roster-join');
  schedule(now);
  return joined;
}

/**
 * When each owner kind last showed activity, per repository (A7): a roster
 * heartbeat, or the park or return of one of its waits. In memory like the roster,
 * and for the same reason never persisted. Only owner kinds are kept, and no more
 * repositories than `MAX_AGENTS`, since a wait's `repo` comes off the loopback port.
 */
const activity = new Map();

/** When this daemon started, which is what an unseen kind counts from (never from zero). */
let startedAt = Date.now();

export function noteActive({ cwd, kind }, now = Date.now()) {
  if (!OWNER_KINDS.includes(kind)) return;
  const key = repoKey(cwd);
  if (!activity.has(key) && activity.size >= MAX_AGENTS) return;
  activity.set(key, { ...activity.get(key), [kind]: now });
}

export function lastActive(repo, kind) {
  return activity.get(repoKey(repo))?.[kind] ?? startedAt;
}

/**
 * When the yellow crew was last seen, per repository: its last tool call (yellow-never-idle L5), observed, never the
 * stored `live` flag, or the last co-pilot grant there, whichever is later (idle-nag-grant L3). In memory and bounded
 * like `activity`; a restart counts as a heartbeat, so unseen reads `startedAt`.
 */
const crewSeen = new Map();

/** The longest a gate hold counts as the crew seen (idle-nag-wait A3): `pilot checks --wait`'s own maximum. */
export const CREW_HOLD_MAX_MS = 60 * 60_000;

/**
 * The open gate holds, each `{ key, repo, start }` (idle-nag-wait L1, L3): a running gate or CI wait's open request.
 * Observed from a live process and never stored (ADR 0193 L5 stands); bounded at `MAX_AGENTS`.
 */
const crewHolds = new Set();

const heldUntil = (hold, now) => Math.min(now, hold.start + CREW_HOLD_MAX_MS);

/** The later of the last moment the crew was seen and, for each open hold here, now up to its cap (L3). */
export function crewSeenAt(repo) {
  const key = repoKey(repo);
  const now = Date.now();
  let seen = crewSeen.get(key) ?? startedAt;
  for (const hold of crewHolds) if (hold.key === key) seen = Math.max(seen, heldUntil(hold, now));
  return seen;
}

/**
 * Opens a gate hold in `cwd`'s repository, the grain heartbeats use (L4): the crew counts as seen until the release,
 * which is good once and sees the crew at its own moment or at `start + CREW_HOLD_MAX_MS`, whichever is earlier.
 */
export function holdCrewSeen(cwd, now = Date.now()) {
  const key = repoKey(directory(cwd));
  if (crewHolds.size >= MAX_AGENTS) throw new AgentRefusal(`the deck holds ${MAX_AGENTS} gate holds at once and no more`);
  const repo = repoOf(key) ?? key;
  const hold = { key: repoKey(repo), repo, start: now };
  crewHolds.add(hold);
  return () => {
    if (!crewHolds.delete(hold)) return;
    const at = heldUntil(hold, Date.now());
    if (crewSeen.get(hold.key) >= at) return;
    seeCrew(repo, at);
    // Told, so the idle timers re-arm for the moved moment: none may be armed, the last episode noted at or after the hold.
    announce('crew-release');
  };
}

function noteCrew(agentType, repo, now) {
  if (isYellowCrew(agentType)) seeCrew(repo, now);
}

/** A `deck_ticket co-pilot` grant in `repo` that succeeded: its moment counts as the crew seen (idle-nag-grant L3). */
export function noteGrant(repo, now = Date.now()) {
  seeCrew(repo, now);
}

function seeCrew(repo, now) {
  const key = repoKey(repo);
  crewSeen.delete(key);
  if (crewSeen.size >= MAX_AGENTS) crewSeen.delete(crewSeen.keys().next().value);
  crewSeen.set(key, now);
}

/**
 * The waits each owner kind holds right now, per repository: a kind holding one is at
 * work for as long as it holds it (L6), which a note at each end alone would not show
 * once a wait outlasts `LIVE_WINDOW_MS`. Each entry is `{ count, since }`, `since` being
 * when the first of its holds began, which the state line reads as `listening` (L5).
 * Returns the release, called as the wait returns.
 *
 * The pages are told on the first hold and the last release of a kind in a repository,
 * the only moments `heldWaits` can change; a hold or release in between says nothing.
 * The last release is told `RELEASE_GRACE_MS` late (wait-notices L3, A1): a `deck_wait`
 * re-polls a second after each return, and a re-hold inside the grace cancels the notice
 * and keeps the first `since`. Only the notice waits: the kind stops being held at once.
 */
const held = new Map();
const heldKey = (repo, kind) => `${kind} ${repoKey(repo)}`;

/** Keys released but not yet told, each `{ since, timer }`: never read as held. */
const releasing = new Map();

export function holdWait(repo, kind) {
  const key = heldKey(repo, kind);
  const was = held.get(key);
  const grace = releasing.get(key);
  if (grace !== undefined) {
    clearTimeout(grace.timer);
    releasing.delete(key);
  }
  held.set(key, { count: (was?.count ?? 0) + 1, since: was?.since ?? grace?.since ?? Date.now() });
  if (was === undefined && grace === undefined) announce('wait-hold');
  let spent = false;
  return () => {
    // Each release is good once, so a second call never takes a later hold with it.
    if (spent) return;
    spent = true;
    const now = held.get(key);
    if (now === undefined) return;
    if (now.count > 1) return held.set(key, { ...now, count: now.count - 1 });
    held.delete(key);
    const timer = setTimeout(() => {
      releasing.delete(key);
      announce('wait-release');
    }, RELEASE_GRACE_MS);
    // Unreferenced, like the sweep: a test that ends in a grace does not hang the suite on it.
    timer.unref();
    releasing.set(key, { since: now.since, timer });
  };
}

/** Whether `repo` holds a parked wait of `kind`. */
export const holdsWait = (repo, kind) => held.has(heldKey(repo, kind));

/** Every repository holding a wait, by `repoKey`: the earliest `since` across its kinds, as ms. */
export function heldWaits() {
  const waits = {};
  for (const [key, { since }] of held) {
    const repo = key.slice(key.indexOf(' ') + 1);
    waits[repo] = Math.min(waits[repo] ?? since, since);
  }
  return waits;
}

/** Whether an agent of `kind` was seen in `repo` inside the roster's window, or holds a wait: a kind never seen is not live, whenever the daemon started. */
export function seenLive(repo, kind, now = Date.now()) {
  return held.has(heldKey(repo, kind)) || now - (activity.get(repoKey(repo))?.[kind] ?? -Infinity) < ROSTER_WINDOW_MS;
}

/** When `kind` counts as quiet in `repo` (L6, L7): a live window after its last activity. */
export function quietAt(repo, kind, now = Date.now()) {
  return (held.has(heldKey(repo, kind)) ? now : lastActive(repo, kind)) + LIVE_WINDOW_MS;
}

/**
 * Everyone whose last tool call has fallen out of the window, taken off and
 * announced. Answers whether it took anybody, which is what the timer below and
 * the staleness test both ask.
 *
 * The sweep is the whole of departure (ADR 0024): a `SubagentStop` hook would
 * miss every agent that was killed, so the roster would need this anyway, and
 * this alone is the cheaper half.
 */
export function sweepAgents(now = Date.now()) {
  let left = false;
  for (const [key, agents] of decks) {
    for (const [agentId, agent] of agents) {
      if (isLive(agent, now)) continue;
      agents.delete(agentId);
      left = true;
    }
    if (agents.size === 0) decks.delete(key);
  }
  if (left) announce('roster-leave');
  return left;
}

/**
 * The next departure, timed rather than polled: nothing is scheduled while the
 * roster is empty, and one timer at a time waits for the oldest heartbeat to
 * fall out of the window. It is unreferenced, so it is the daemon's own server
 * that keeps the process up and a test that leaves an agent on the roster does
 * not leave the suite hanging on this.
 */
function schedule(now) {
  if (sweeping) clearTimeout(sweeping);
  sweeping = null;

  let oldest = null;
  for (const agents of decks.values()) {
    for (const agent of agents.values()) {
      if (oldest === null || agent.lastSeen < oldest) oldest = agent.lastSeen;
    }
  }
  if (oldest === null) return;

  sweeping = setTimeout(
    () => {
      sweeping = null;
      sweepAgents(Date.now());
      schedule(Date.now());
    },
    Math.max(oldest + ROSTER_WINDOW_MS - now, 0) + 1,
  );
  sweeping.unref();
}

/**
 * Who is live, by deck: what the page is rendered from, and the one shape the
 * rest of the package sees. Keyed by `repoKey` the way `listDeckNumbers` is, so
 * a tab finds its own agents however the path that reported them was spelled.
 *
 * Staleness is applied here as well as in the sweep, because a page served in
 * the moment between an agent's window closing and the timer coming round must
 * not draw it: the window is what "live" means, and the sweep is only what tells
 * the pages about it.
 */
export function listAgents(now = Date.now()) {
  const roster = {};
  for (const [key, agents] of decks) {
    const live = [...agents.values()]
      .filter((agent) => isLive(agent, now))
      .sort((left, right) => left.since - right.since)
      .map((agent) => ({ agentType: agent.agentType, since: new Date(agent.since).toISOString(), lastSeen: new Date(agent.lastSeen).toISOString() }));
    if (live.length) roster[key] = live;
  }
  return roster;
}

/**
 * Empty the roster. The daemon never does this — its roster is as long-lived as
 * it is — but a test's is not, and a module that remembers between tests is a
 * test that only passes first. Activity goes with it and the start moves to now,
 * which is what a restarted daemon sees.
 */
export function forgetAgents() {
  decks.clear();
  activity.clear();
  crewSeen.clear();
  crewHolds.clear();
  held.clear();
  for (const { timer } of releasing.values()) clearTimeout(timer);
  releasing.clear();
  heardAt = null;
  startedAt = Date.now();
  if (sweeping) clearTimeout(sweeping);
  sweeping = null;
}
