/**
 * The Tickets panel as data (rune-deck-ui S15, spec 2, 3): the red, yellow and green queues the page's `renderStrips`
 * draws for a repository tab, each row with its state label, which arrows it has and its Continue state. The lane
 * reads are the page's (`laneOf`, `coPilotStateOf`); `swapOf` is `renderTicketQueue`'s, which lives inline there.
 */
import { namingIn } from '../item-index.mjs';
import {
  coPilotStateOf,
  isBlocking,
  isLanding,
  isPaused,
  isQueued,
  laneOfState,
  nextTicketOf,
  openQuestionsOf,
  stateOf,
  ticketQueueOf,
} from '../items.mjs';
import { laneOf, runnableYellowOf } from '../lanes.mjs';
import { partsWords } from '../../scripts/plan-size.mjs';
import { remindersView } from '../reminders.mjs';
import { landingFor, tabFor } from '../tabs.mjs';
import { markWords, waitOf } from '../waiting.mjs';
import { ticketLabelOf } from '../ui/render-rail.mjs';
import { tabsIn } from './derived.mjs';
import { ticketMarks } from './ticket-marks.mjs';

/** The page's three queues, in its order and under its headings (ticket-states spec 3), and the small jobs while there are any. */
const QUEUES = [
  ['red', 'Red'],
  ['yellow', 'Yellow'],
  ['green', 'Green'],
  ['small', 'Small jobs'],
];

/** A row's state in words: its label and the mark. Rune draws them on one line that does not wrap, so no title joins them. */
const stateWords = (label, wait) => [label, markWords(wait)].filter(Boolean).join(' · ');

export function ticketsView(reads, query = {}) {
  const { run = null } = query;
  const tabs = tabsIn(reads);
  const tab = run === null ? landingFor(tabs) : tabFor(tabs, run);
  if (!tab) return { repo: null, groups: [], running: [], reminders: [] };
  const { items } = reads;
  const { repo, switching, coPilot } = tab;
  const { sizeOf, running } = ticketMarks(repo, { records: tab.records, rights: tab.rights });
  const lanes = Object.fromEntries(['red', 'green'].map((state) => [state, laneOf(items, repo, laneOfState(state), { switching })]));
  // The rows in hand: every live ticket, else each stage's next (overview-one-ticket spec 10; three-lanes spec 6).
  const live = Object.values(lanes).map((lane) => lane.ticket).filter(Boolean);
  const marked = new Set((live.length ? live : Object.values(lanes).map((lane) => lane.next).filter(Boolean)).map((ticket) => ticket.id));
  const coPilotState = coPilotStateOf(items, repo, coPilot, switching);
  const coPilotPendingTo = coPilotState === 'switching' ? switching.coPilot.to : null;
  // A `queued` co-pilot lane's yellow head carries the co-pilot's `next` (the page's `yellowHead`).
  const yellowHead = coPilotState === 'queued' ? runnableYellowOf(items, repo)[0] : undefined;
  const groups = QUEUES.map(([colour, label]) => {
    const tickets = ticketQueueOf(items, repo, colour);
    const pendingTo = lanes[colour]?.pending ?? null;
    // A main-lane switch pending locks its own lane's arrows (ticket-state-accents spec 14).
    const locked = colour === 'small' || (colour !== 'yellow' && pendingTo !== null);
    const swapOf = (ticket) =>
      colour === 'small' ? null : colour === 'yellow'
        ? ticket.id === coPilot ? null : ticket.id === coPilotPendingTo ? 'pending' : coPilotPendingTo ? 'locked' : 'idle'
        : marked.has(ticket.id) || isLanding(ticket, items) ? null : ticket.id === pendingTo ? 'pending' : isPaused(ticket) ? null : pendingTo ? 'locked' : 'idle';
    // The page row's further lines (`renderTicketRow`): `next`, live, re-cut, questions, size, artefact, threads, spec.
    const head = lanes[colour] ? nextTicketOf(items, repo, colour) : yellowHead;
    const rows = tickets.map((ticket, index) => {
      const asked = openQuestionsOf(items, ticket.id);
      const wait = waitOf(ticket, items);
      return {
        id: ticket.id,
        name: ticket.title,
        href: `/thread/${encodeURIComponent(ticket.id)}`,
        state: stateWords(ticketLabelOf(ticket, stateOf(ticket), items), wait),
        waiting: wait.step || wait.after.length ? wait : null,
        canMove: { up: !locked && index > 0, down: !locked && index < tickets.length - 1 },
        switch: swapOf(ticket),
        next: ticket.id === head?.id ? (colour === 'yellow' ? 'co-pilot' : 'main') : null,
        mark: colour === 'yellow' && ticket.id === coPilot ? 'co-pilot' : marked.has(ticket.id) ? 'in-hand' : null,
        live: ticket.live === true && !isLanding(ticket, items),
        recut: ticket.recut && colour === 'red' ? String(ticket.recut.why ?? '') : null,
        questions: { count: asked.length, blocking: asked.filter(isBlocking).length },
        // The signed plan's alone; a ticket's own stored count is never drawn (edge-cases-in-plans E12, E15).
        parts: Number.isInteger(ticket.plan?.sliceCount) ? partsWords(ticket.plan) : null,
        size: sizeOf(ticket),
        artefact: ticket.plan
          ? { name: String(ticket.plan.artefact), gate1: ticket.plan.gate1, ...(ticket.plan.planVersion && { version: String(ticket.plan.planVersion).slice(0, 7) }) }
          : null,
        threads: namingIn(items, ticket.id)
          .filter((item) => item.ticket === ticket.id && isQueued(item))
          .map(({ id, kind, title }) => ({ id, kind, title })),
        spec: ticket.body ?? '',
      };
    });
    return { colour, label, rows };
  }).filter(({ colour, rows }) => colour !== 'small' || rows.length > 0);
  return { repo, groups, running, reminders: remindersView(items, repo) };
}

export default ({ reads, query }) => ticketsView(reads, query);
