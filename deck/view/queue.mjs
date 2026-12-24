/** The queue region (S7, L2): the page's cards and state lines, every string from the page's renderers (spec 11). */
import { accentOf, coPilotStateOf, isOpen, lastSaidAt, livePhaseOf, threadState, ticketWornBy } from '../items.mjs';
import { pilotStateOf } from '../pilot-state.mjs';
import { foldedOf, queueOf, shownOf } from '../status.mjs';
import { landingFor, tabFor, tabsOf } from '../tabs.mjs';
import {
  BLOCKING_BADGE, PREVIEW_CHARS, PREVIEW_LINES, STATE_BUCKETS, hrefFor, renderCardAnswers, renderCardDone, renderChainNote, renderKind,
  renderReportOwed, renderStepsOwed, renderTypeNote, stepsOwedOf,
} from '../ui/render-cards.mjs';
import { foldSummary } from '../ui/render-pages.mjs';
import { renderAsked, renderByline, renderCardClose, renderTicketStanding, titleOf } from '../ui/render-parts.mjs';
import { ENDED_NOTE } from '../ui/render-rail.mjs';
import { confirmWords, optionsOf } from './reply.mjs';
import { ticketLineOf, titled } from './thread.mjs';

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", '#x27': "'" };
const unescape = (text) => text.replace(/&(amp|lt|gt|quot|#39|#x27);/g, (_, name) => ENTITIES[name]);

/** The words a renderer's HTML shows, tags dropped: the label the page's reader sees. */
const plain = (html) => unescape(html.replace(/<[^>]*>/g, '')).trim();

/** The words inside the first `tag` of a renderer's HTML that `mark` opens, or undefined when it draws none. */
const wordsIn = (html, mark, tag) => {
  const at = html.indexOf(mark);
  return at === -1 ? undefined : plain(html.slice(at, html.indexOf(`</${tag}>`, at)));
};

/** An object without its undefined, empty and false fields: a card is sent only what it draws. */
const drawn = (fields) => Object.fromEntries(Object.entries(fields).filter(([, value]) => value && value.length !== 0));

/**
 * One line of a renderer's HTML as the runs it is drawn in, spaces kept: a thread's link carries the `id` it
 * opens, a code span `code`. The renderers draw no other tag inside a line.
 */
const runsOf = (html) =>
  [...html.matchAll(/<a\b[^>]*href="\/thread\/([^"#]*)"[^>]*>(.*?)<\/a>|<code>(.*?)<\/code>|([^<]+)/gs)].map(([, id, link, code, text]) =>
    id !== undefined ? { text: unescape(link), id: decodeURIComponent(id) } : code !== undefined ? { text: unescape(code), code: true } : { text: unescape(text) });

/** The runs inside each `<tag class="name">` line a renderer draws. */
const linesOf = (html, tag, name) =>
  [...html.matchAll(new RegExp(`<${tag} class="${name}">(.*?)</${tag}>`, 'gs'))].map(([, line]) => runsOf(line));

/** What a sent answer reads after its label: deck.css draws it, `.choices button.sent::after`. */
const SENT_MARK = '— sent';

/** Each answer's button as the page's card draws it, by its value; a confirm step's own Confirm repeats one, so the first stands. */
function buttonsOf(html) {
  const buttons = new Map();
  for (const [, value, rest, words] of html.matchAll(/<button type="submit" name="choice" value="([^"]*)"([^>]*)>(.*?)<\/button>/gs)) {
    const label = unescape(value);
    const classes = /class="([^"]*)"/.exec(rest)?.[1].split(' ') ?? [];
    if (!buttons.has(label)) buttons.set(label, { classes, mark: wordsIn(words, '<span class="quiet">', 'span') });
  }
  return buttons;
}

/**
 * The `choice` options the card's `/reply` form offers: the reply box's own, each confirming one with its words,
 * and each as the page draws its button: `sent` and `locked` after a press, `dashed` and `quiet` when it is no answer.
 */
const cardOptions = (item, buttons) =>
  optionsOf(item).map(({ label, confirm, recommended, locked }) => {
    const { classes = [], mark } = buttons.get(label) ?? {};
    const teach = classes.includes('teach');
    return {
      label, confirm, recommended,
      ...(confirm ? confirmWords(item, label) : {}),
      ...drawn({ mark, locked, sent: classes.includes('sent'), dashed: teach || classes.includes('assume'), quiet: teach }),
    };
  });

/** The body as the card's preview cuts it (D6): six lines or 400 characters, kept as markdown (L8), and whether it was cut. */
function excerptOf(body) {
  const text = String(body ?? '').replace(/\s+$/, '');
  const excerpt = [...text.split('\n').slice(0, PREVIEW_LINES).join('\n')].slice(0, PREVIEW_CHARS).join('');
  return { excerpt, cut: excerpt !== text };
}

/** The ticket a card's kind line names, the thread its press opens, and where the ticket stands, as the page words it. */
function standingOn(item, items, lanes) {
  const words = wordsIn(renderTicketStanding(item, items, lanes), '<span class="standing">', 'span');
  if (words === undefined) return undefined;
  const { id, title } = ticketWornBy(item, items);
  return { id, title: String(title), words };
}

/** A user thread's Close on its card: its label, what it asks first, and the button that says yes. */
function closeOf(html) {
  if (html === '') return undefined;
  const [label, yes] = [...html.matchAll(/<button\b[^>]*>(.*?)<\/button>/gs)].map(([, words]) => plain(words));
  return { label, ask: wordsIn(html, '<p>', 'p'), yes };
}

/** `lanes` is `readDeck()`'s: the ticket line reads where the card's ticket stands from it, as the thread page's does. */
export function cardOf(item, { items, lanes, tab, back, all }) {
  const state = threadState(item);
  const standing = standingOn(item, items, lanes);
  const doneHtml = renderCardDone(item, back);
  const done = doneHtml !== '';
  const answers = renderCardAnswers(item, back);
  const close = closeOf(renderCardClose(item, back));
  const { excerpt, cut } = excerptOf(item.body);
  const kind = renderKind(item);
  return {
    id: item.id,
    title: String(item.title ?? ''),
    href: `/thread/${encodeURIComponent(item.id)}`,
    accent: accentOf(item, items),
    state,
    // Which of the page's state colours the bar reads in: `renderThreadState`'s bucket.
    tone: STATE_BUCKETS[state] ?? 'waiting',
    kind: plain(kind.replace(BLOCKING_BADGE, '')),
    by: plain(renderByline(item.author)),
    at: lastSaidAt(item) ?? null,
    // Every card that belongs to a ticket names it, as the HTML card does (A2).
    ...(standing ? { ticket: ticketLineOf(item, items, lanes), standing } : {}),
    // Cut first, then titled as the thread's body is (spec 12), so a cut never splits a written link.
    excerpt: titled(excerpt, items),
    ...(tab ? { tab: { code: tab.name, href: hrefFor(tab, all), run: tab.repo } } : {}),
    options: isOpen(item) ? cardOptions(item, buttonsOf(answers)) : [],
    closable: close !== undefined,
    // An open steps thread: the card's Done, one press closing it and its ticket (steps-done-prune).
    done,
    // The same open steps thread's `<owed> of <total> owed`, as the HTML card's kind line counts it (fewest-user-steps 5).
    ...(done ? { steps: stepsOwedOf(item) } : {}),
    // What only some cards say, each absent when the page's card leaves it out.
    ...drawn({
      badge: kind.includes(BLOCKING_BADGE) && plain(BLOCKING_BADGE),
      setOff: wordsIn(titleOf(item, items), '<span class="ref">', 'span'),
      chainNote: linesOf(renderChainNote(item), 'p', 'chain-note')[0],
      note: plain(renderTypeNote(item)),
      more: cut && '…',
      owed: [renderReportOwed(item, items), renderStepsOwed(item)].map((html) => wordsIn(html, '<span class="owed">', 'span')).filter(Boolean),
      asked: linesOf(renderAsked(item, items), 'div', 'asked'),
      sentMark: answers && SENT_MARK,
      reply: wordsIn(answers, '<a class="to-thread"', 'a'),
      dismiss: answers.includes('action="/dismiss-item"') && plain(/<button\b.*?<\/button>/s.exec(answers)[0]),
      close,
      doneLabel: done && wordsIn(doneHtml, '<button', 'button'),
      settled: !isOpen(item),
    }),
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
