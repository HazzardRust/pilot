/**
 * The body of `GET /api/record` (deck-store-speed spec 5, 7; L1-L3): the newest run record written in a directory,
 * for the SessionStart hook that hands it to a fresh session (L7 of run-record), with everything a client of that
 * directory reads beside it. A read, and nothing more: it marks no reply delivered, which is why the hook asks here
 * rather than through deck_read.
 *
 * Every helper reads the one deck it is handed (the idle wakes read the snapshot through `repliesSince`), by default
 * the shared deep-frozen snapshot (ADR 0236 L5), so a record
 * ask parses `deck.json` at most once per change of it and not at all on a repeat. Each helper only reads: a write
 * through the snapshot throws instead of reaching the next reader.
 */

import { seenLive } from './agents.mjs';
import { successorDue } from './crew-handoff.mjs';
import { pauseOf } from './deck-pause.mjs';
import { digestsOf } from './digest.mjs';
import { KIND_CHAT, sameRepo, stateOf } from './items.mjs';
import { agentsToStart } from './items-pass.mjs';
import { lanesOf } from './lanes.mjs';
import { idleRecordOf } from './listen-idle.mjs';
import { offMain } from './off-main.mjs';
import { owedThreadsOf } from './owed.mjs';
import { openWindow } from './read.mjs';
import { runState } from './run-state.mjs';
import { linesAllowed } from './small.mjs';
import { deckSnapshot } from './store-snapshot.mjs';
import { budgetFor, coPilotFor, recordForTicket, resumableRecordFor, yellowHeadOf } from './store-runs.mjs';
import { workSince } from './work.mjs';

/**
 * The yellow head a session start re-briefs from. A paused deck serves the co-pilot's own ticket alone, while it is live
 * or its successor is owed: any other is new work (deck-message-events A10).
 */
function yellowFor(repo, deck) {
  if (pauseOf(deck) === null) return yellowHeadOf(repo, deck);
  const coPilot = coPilotFor(repo, deck);
  if (coPilot === null || !(coPilot.live || successorDue(deck.items, coPilot.ticket, repo))) return null;
  return yellowHeadOf(repo, { ...deck, items: deck.items.filter(({ id }) => id === coPilot.ticket) });
}

/**
 * `answer` with its private yellow plan's run folder on this machine (private-run-files S10), found off main since
 * `planHome` runs git (ADR 0298). A folder that cannot be found is left out, and the rest is still served.
 */
export async function withPlanDir(answer, repo) {
  if (!answer.yellow?.plan.planVersion) return answer; // an old-style plan is read where it is committed
  const { plan } = answer.yellow;
  try {
    const dir = await offMain('../scripts/plan-home.mjs', 'planDir', { repo, artefact: plan.artefact });
    return { ...answer, yellow: { ...answer.yellow, plan: { ...plan, dir } } };
  } catch (err) {
    console.error(`[deck] no run folder for the plan ${plan.artefact} of ${repo}: ${err.message}`);
    return answer;
  }
}

/** The record answer for `query` (`repo`, and `ticket` when asked for), read off `deck`. Throws `DeckRefusal` as each helper does. */
export function recordAnswer(query, deck = deckSnapshot()) {
  const repo = query.get('repo');
  // `?ticket=` asks for that ticket's record and the ticket, its plan included (ticket-states L5).
  const ticket = query.get('ticket');
  // Without `ticket`, a main directory's yellow head too (yellow-agent S6): the main session's co-pilot to re-brief.
  const found = ticket === null
    ? { record: resumableRecordFor(repo, deck), yellow: yellowFor(repo, deck) }
    : recordForTicket(repo, ticket, deck);
  // And how many agents this session holds, itself included (pilot-branch L27): the main half of the split.
  // And whether this directory's co-pilot is live (clear-waits-co-pilot L7): the hand-off mod's look holds its /clear on it.
  // And the directory's lanes (idle-main-lane L3): the refusal and lane lines every client prints as spelled.
  // And the threads the pilot still owes it (yellow-lane L6), so the hooks need not compute them,
  // and the gates it has signed since its last hand-off (yellow-lane A5), for the guard's work lane.
  // And whether its pilot is idle and when it lets go (idle-listen L2), and whether a wait is parked for it (`listening`).
  // And the start's digests of its long and crew threads, none owed, and its open threads (resume-handed-needs L5).
  const { items } = deck;
  const coPilot = coPilotFor(repo, deck);
  const owed = owedThreadsOf(items, repo, coPilot);
  return {
    // A ticket's record as `pilot state` prints it (run-facts spec 4).
    ...found, ...(ticket !== null && found.record && { state: runState(found.record) }),
    // How many lines a small job may change, for `pilot small`.
    ...(found.ticket && stateOf(found.ticket) === 'small' && { small: linesAllowed(deck.items, found.ticket) }), budget: budgetFor(repo, deck).main, coPilot, lanes: lanesOf(repo, deck),
    owed, work: workSince(items, repo),
    ...idleRecordOf(items, repo, coPilot, deck), // its `wakes` are left untaken: nothing here marks a reply
    digests: digestsOf(items, repo, owed), openThreads: openThreadsOf(items, repo),
    // The agents a fresh pilot starts, none while the deck is paused (ADR NNNN).
    starts: pauseOf(deck) === null ? agentsToStart(items, repo, (kind) => seenLive(repo, kind)) : [],
  };
}

/** How many open threads a start lists, the hook's own read's limit (`hooks/session-handoff.js` MAX_ITEMS). */
const OPEN_THREADS = 20;

/**
 * `repo`'s open threads as a start lists them (spec 5, L6): the chat left out, then `openWindow`'s newest 20 with
 * REPORT_CAP reports, by id; `leftOut` names those the limit cut, absent when none.
 */
function openThreadsOf(items, repo) {
  const window = openWindow(items.filter((item) => sameRepo(item?.repo, repo) && item.kind !== KIND_CHAT), OPEN_THREADS);
  return { ids: window.items.map((item) => item.id), ...(window.leftOut ? { leftOut: window.leftOut } : {}) };
}
