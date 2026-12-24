/** The queue region (S7, L2): the page's cards and state lines, every string from the page's renderers (spec 11). */
import { accentOf, coPilotStateOf, isBlocking, isOpen, lastSaidAt, livePhaseOf, threadState, ticketWornBy } from '../items.mjs';
import { pilotStateOf } from '../pilot-state.mjs';
import { foldedOf, queueOf, shownOf } from '../status.mjs';
import { landingFor, tabFor, tabsOf } from '../tabs.mjs';
import {
  BLOCKING_BADGE, PREVIEW_CHARS, PREVIEW_LINES, STATE_BUCKETS, hrefFor, renderCardAnswers, renderCardDone, renderChainNote,
  renderKind, renderReportOwed, renderStepsOwed, renderTypeNote, stepsOwedOf,
} from '../ui/render-cards.mjs';
import { foldSummary } from '../ui/render-pages.mjs';
import { renderAsked, renderCardClose, renderTicketStanding, titleOf } from '../ui/render-parts.mjs';
import { ENDED_NOTE } from '../ui/render-rail.mjs';
import { confirmWords, optionsOf } from './reply.mjs';
import { ticketLineOf, titled } from './thread.mjs';

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", '#x27': "'" };
const unescape = (text) => text.replace(/&(amp|lt|gt|quot|#39|#x27);/g, (_, name) => ENTITIES[name]);

/** The words a renderer's HTML shows, tags dropped: the label the page's reader sees. */
const plain = (html) => unescape(html.replace(/<[^>]*>/g, '')).trim();

/** The card's row as the page draws it (`renderCardAnswers`): each button's label to its classes and whether it is disabled, the first of a label winning over its Confirm. */
function drawnRow(html) {
  const buttons = new Map();
  for (const [, attrs] of html.matchAll(/<button type="submit" name="choice"([^>]*)>/g)) {
    const label = unescape(/ value="([^"]*)"/.exec(attrs)?.[1] ?? '');
    const classes = (/ class="([^"]*)"/.exec(attrs)?.[1] ?? '').split(' ');
    // The attribute, never the word in an option's own label.
    const locked = / disabled\b/.test(attrs.replace(/ value="[^"]*"/, ''));
    if (!buttons.has(label)) buttons.set(label, { classes, locked });
  }
  return buttons;
}

/** The `choice` options the card's `/reply` form offers: the reply box's own, each confirming one with its words, and what an answer already sent did to it. */
const cardOptions = (item, row) => optionsOf(item).map(({ label, confirm, recommended }) => ({
  label, confirm, recommended,
  ...(confirm ? confirmWords(item, label) : {}),
  ...(row.get(label)?.locked ? { locked: true } : {}),
  ...(row.get(label)?.classes.includes('sent') ? { sent: true } : {}),
}));

/** `renderChoice`'s mark on the pilot's recommended answer. */
const RECOMMENDED = '<span class="quiet">(recommended)</span>';

/** What the page draws beside the options: which of them are the deck's own offers (deck.css dashes them, Teach me quiet too), an unknown kind's Dismiss and the Reply link. */
function cardOffers(html, row) {
  const having = (...names) => [...row].filter(([, { classes }]) => names.some((name) => classes.includes(name))).map(([label]) => label);
  const [dashed, quiet] = [having('assume', 'teach'), having('teach')];
  const reply = plain(/<a class="to-thread"[^>]*>.*?<\/a>/.exec(html)?.[0] ?? '');
  return {
    ...(dashed.length ? { dashed } : {}),
    ...(quiet.length ? { quiet } : {}),
    ...(html.includes('action="/dismiss-item"') ? { dismiss: [...row.keys()][0] } : {}),
    ...(reply ? { reply } : {}),
    ...(html.includes(RECOMMENDED) ? { recommendedMark: plain(RECOMMENDED) } : {}),
    // deck.css's `.choices button.sent::after`.
    ...(row.size ? { sentMark: '— sent' } : {}),
  };
}

/** A user thread's Close as the page's row draws it (`renderCloseConfirm`): its label, its question and its Confirm. */
function closeWordsOf(html) {
  const [label, yes] = [...html.matchAll(/<button [^>]*>(.*?)<\/button>/gs)].map(([, words]) => plain(words));
  return { label, ask: plain(/<p>(.*?)<\/p>/s.exec(html)?.[1] ?? ''), yes };
}

/** `renderAsked`'s lines ("Waits on: …", "Skipped: …"), each as runs of text, a run with an `id` the way into that thread. */
const askedOf = (item, items) =>
  [...renderAsked(item, items).matchAll(/<div class="asked">(.*?)<\/div>/gs)].map(([, line]) =>
    line.split(/(<a [^>]*>.*?<\/a>)/s).filter(Boolean).map((run) => {
      const id = /^<a [^>]*href="\/thread\/([^"]*)"/.exec(run)?.[1];
      const text = unescape(run.replace(/<[^>]*>/g, ''));
      return id === undefined ? { text } : { text, id: decodeURIComponent(id) };
    }));

/** The page's words that only some cards say, each absent where the page draws nothing. */
function saidOnly(item, items, lanes, back) {
  const asked = askedOf(item, items);
  const close = renderCardClose(item, back);
  const worn = renderTicketStanding(item, items, lanes) ? ticketWornBy(item, items) : undefined;
  const words = {
    blocking: isBlocking(item) ? plain(BLOCKING_BADGE) : '',
    reportOwed: plain(renderReportOwed(item, items)).replace(/^· /, ''),
    // The part of the title the page sets off as a chip (`titleOf`).
    titleRef: plain(/<span class="ref">.*<\/span>/s.exec(titleOf(item, items))?.[0] ?? ''),
    // Markdown, as the excerpt is, so its command reads as code.
    chainNote: plain(renderChainNote(item).replace(/<\/?code>/g, '`')),
    typeNote: plain(renderTypeNote(item)),
    more: excerptOf(item.body) === String(item.body ?? '').replace(/\s+$/, '') ? '' : '…',
    ticketId: worn?.id ?? '',
    // The part of the ticket line the page draws as the ticket's link.
    ticketRef: worn?.title ?? '',
    stepsOwed: plain(renderStepsOwed(item)).replace(/^· /, ''),
    doneLabel: plain(/<button [^>]*>.*?<\/button>/s.exec(renderCardDone(item, back))?.[0] ?? ''),
  };
  return {
    ...Object.fromEntries(Object.entries(words).filter(([, text]) => text !== '')),
    ...(asked.length ? { asked } : {}),
    ...(close ? { close: closeWordsOf(close) } : {}),
    ...(isOpen(item) ? {} : { settled: true }),
  };
}

/** The body as the card's preview cuts it (D6): six lines or 400 characters, kept as markdown (L8). */
function excerptOf(body) {
  const text = String(body ?? '').replace(/\s+$/, '');
  return [...text.split('\n').slice(0, PREVIEW_LINES).join('\n')].slice(0, PREVIEW_CHARS).join('');
}

/** `lanes` is `readDeck()`'s: the ticket line reads where the card's ticket stands from it, as the thread page's does. */
export function cardOf(item, { items, lanes, tab, back, all }) {
  const state = threadState(item);
  const ticket = ticketLineOf(item, items, lanes);
  const done = renderCardDone(item, back) !== '';
  const answers = renderCardAnswers(item, back);
  const row = drawnRow(answers);
  return {
    id: item.id,
    title: String(item.title ?? ''),
    href: `/thread/${encodeURIComponent(item.id)}`,
    accent: accentOf(item, items),
    state,
    // Which of the page's state colours the bar reads in: `renderThreadState`'s bucket.
    tone: STATE_BUCKETS[state] ?? 'waiting',
    kind: plain(renderKind(item).replace(BLOCKING_BADGE, '')),
    at: lastSaidAt(item) ?? null,
    // Every card that belongs to a ticket names it, as the HTML card does (A2).
    ...(ticket ? { ticket } : {}),
    ...saidOnly(item, items, lanes, back),
    // Cut first, then titled as the thread's body is (spec 12), so a cut never splits a written link.
    excerpt: titled(excerptOf(item.body), items),
    // `run` is what the link's press asks for, as the strip's `repo` is.
    ...(tab ? { tab: { code: tab.name, href: hrefFor(tab, all), run: tab.repo } } : {}),
    options: isOpen(item) ? cardOptions(item, row) : [],
    ...cardOffers(answers, row),
    closable: renderCardClose(item, back) !== '',
    // An open steps thread: the card's Done, one press closing it and its ticket (steps-done-prune).
    done,
    // The same open steps thread's `<owed> of <total> owed`, as the HTML card's kind line counts it (fewest-user-steps 5).
    ...(done ? { steps: stepsOwedOf(item) } : {}),
  };
}

const PHASES = ['red', 'yellow', 'green'];
/** A tab's phase: its live ticket's state, else implementing while its co-pilot holds a ticket (three-lanes). */
const phaseRank = (tab, items) => {
  const held = coPilotStateOf(items, tab.repo, tab.coPilot, tab.switching) === 'held' ? 'yellow' : null;
  const rank = PHASES.indexOf(livePhaseOf(items, tab.repo) ?? held);
  return rank === -1 ? PHASES.length : rank;
};

/**
 * `reads` is `readDeck()`; `query` is `{ run, all }` as `viewOf` takes it. The cards are the scope's waiting
 * queue (settled cards are the history region's, S18); the state lines are `pilotStateOf`'s, one for a tab, and
 * on the overview one per tab, named and stably sorted planning, implementing, concluding, then the rest.
 */
export function queueView(reads, query = {}, now = Date.now()) {
  const { run = null, all = false, screen = 'home' } = query;
  // The queue is the home page's: the thread page and `/items` draw none of its cards or lines.
  if (screen !== 'home') return { cards: [], folded: [], stateLines: [] };
  const { items } = reads;
  const tabs = tabsOf(reads.runs, items, reads.agents, reads.added, reads.lanes);
  const tab = run === null ? landingFor(tabs) : tabFor(tabs, run);
  const back = hrefFor(tab, all);
  const scoped = tab ? tab.open : queueOf(items);
  const toCard = (item) => cardOf(item, { items, lanes: reads.lanes, tab: tab ? null : tabFor(tabs, item.repo), back, all });
  const cards = shownOf(scoped, items).map(toCard);
  // The fold under the cards, as the HTML home draws it (ADR 0204; rune-read-receipts spec 14, L7).
  const folded = foldedOf(scoped, items).map(toCard);
  const line = (each, name) => {
    const { state, ticket, since } = pilotStateOf(each, items, reads.held, now);
    return { state, ...(name ? { name } : {}), ...(ticket ? { ticket } : {}), ...(since ? { since } : {}) };
  };
  const stateLines = tab
    ? [line(tab)]
    : tabs
        .map((each, i) => ({ each, i, rank: phaseRank(each, items) }))
        .sort((a, b) => a.rank - b.rank || a.i - b.i)
        .map(({ each }) => line(each, each.name));
  const ended = tab?.ended && (tab.runs.length || !tab.added) ? plain(ENDED_NOTE) : undefined;
  const summary = folded.length ? { foldSummary: foldSummary(folded.length) } : {};
  return { ...(ended ? { ended } : {}), cards, folded, ...summary, stateLines };
}

export default ({ reads, query }) => queueView(reads, query);
