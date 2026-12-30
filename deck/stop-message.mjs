/**
 * The deck's one message when building has stopped because every queued ticket waits on the user (waiting-on-you spec 6,
 * A10): posted `STOP_MS` into the stop, closed when a co-pilot is granted again. The rule is `stopDue`'s; here is only
 * the write, on a timer `deck/server-wait.mjs` arms with the others.
 */

import { itemNamed, ticketsIn } from './item-index.mjs';
import { KIND_QUESTION, KIND_TICKET, isOpen, stateOf } from './items.mjs';
import { pauseOf } from './deck-pause.mjs';
import { DeckRefusal, isLiveCoPilot, readDeck, storedCoPilot } from './store-core.mjs';
import { postItem, resolveItem } from './store-items.mjs';
import { deckSnapshot } from './store-snapshot.mjs';
import { STOP_TITLE, isStopMessage } from './gate-holds.mjs';
import { stopDue, tellsStop } from './waiting.mjs';
import { repoKey } from './runs.mjs';

/** Each stop's one timer, by repository, and each message's to close, by its id. */
const stopTimers = new Map();

/** `repo`'s stored co-pilot entry with `live` as the lanes read it, or null. */
const coPilotOf = (deck, repo) => {
  const entry = storedCoPilot(deck, repo);
  return entry && { ...entry, live: isLiveCoPilot(deck, entry) };
};

const dueOf = (deck, repo) => stopDue(deck.items, repo, { coPilot: coPilotOf(deck, repo), paused: pauseOf(deck) !== null });

/** What the message holds of the queue, so its body stays under a question's `MAX_QUESTION_CHARS` however long either is. */
const MAX_LISTED = 5;
const MAX_TITLE = 100;
const titleIn = (items, id) => {
  const { title } = itemNamed(items, id);
  return title.length > MAX_TITLE ? `${title.slice(0, MAX_TITLE - 1)}…` : title;
};

/** A title that opens its thread; a bracket, a line break or a last backslash in it would break the link. */
const linkTo = (items, id) => `[${titleIn(items, id).replace(/\s+/g, ' ').replaceAll('\\', '/').replaceAll('[', '(').replaceAll(']', ')')}](/thread/${id})`;

/** The message's words: how many tickets wait, the quickest step first, then the first few tickets. */
function stopBody({ step, tickets }, items) {
  const count = tickets.length === 1 ? 'The one ticket ready to build waits' : `All ${tickets.length} tickets ready to build wait`;
  const quickest = { question: 'answer the question', plan: 'read the plan', walkthrough: 'do the walkthrough', 'Sign off': 'decide the Sign off' }[step.needs];
  return [
    `${count} on you, so nothing is being built. Quickest first: ${quickest} ${linkTo(items, step.id)}.`,
    ['Waiting:', ...tickets.slice(0, MAX_LISTED).map((id) => `- ${linkTo(items, id)}`), ...(tickets.length > MAX_LISTED ? [`- and ${tickets.length - MAX_LISTED} more`] : [])].join('\n'),
    'The deck closes this message when building starts again.',
  ].join('\n\n');
}

function postStop(repo) {
  const deck = readDeck();
  const due = dueOf(deck, repo);
  if (!due || due.at > Date.now()) return;
  postItem({ kind: KIND_QUESTION, repo, title: STOP_TITLE, body: stopBody(due, deck.items), options: ['Seen'] });
}

/** Arms, with `server-wait.mjs`'s `armOneShots`, one timer per stop and one, due at once, per message a grant has outdated. */
export function armStops(armOneShots) {
  let due;
  try {
    const deck = deckSnapshot();
    const repos = new Map(ticketsIn(deck.items)
      .filter((item) => item?.kind === KIND_TICKET && isOpen(item) && stateOf(item) === 'yellow' && typeof item.repo === 'string')
      .map((ticket) => [repoKey(ticket.repo), ticket.repo]));
    const stops = [...repos.values()].flatMap((repo) => {
      const stop = dueOf(deck, repo);
      return stop ? [[repo, { key: stop.at, at: stop.at }]] : [];
    });
    const outdated = deck.items.filter((item) => isOpen(item) && isStopMessage(item, item.repo) && !tellsStop(item, storedCoPilot(deck, item.repo)));
    due = new Map([...stops, ...outdated.map(({ id }) => [id, { key: 'close', at: 0 }])]);
  } catch (err) {
    console.error('[deck] the stop timers could not read the store:', err.message);
    return;
  }
  const fire = (id, key) => (key === 'close' ? resolveItem(id, 'Building has started again.') : postStop(id));
  // A message the user closed first refuses the deck's close, which is no fault; a refused post would be a stop nobody hears of.
  armOneShots(stopTimers, due, fire, (err, id, key) => {
    if (key !== 'close' || !(err instanceof DeckRefusal)) console.error(`[deck] the message about the stop (${id}) could not be written:`, err.message);
  });
}
