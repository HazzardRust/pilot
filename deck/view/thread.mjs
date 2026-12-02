/**
 * The thread screen's `thread` and `nav` regions as data (rune-deck-ui S8, spec 2, 11): what
 * `renderThreadPage` draws, with every label resolved here (L2) and the body and messages left as
 * markdown with ids read as titles (L8), so the Rune deck draws them with `rune-kit`'s `Markdown`.
 * `threadView` is pure; `seeThread` is the one write, the notice clear `GET /thread/<id>` makes.
 */
import {
  KIND_STEPS, KIND_TICKET, KIND_USER, accentOf, isBlocking, isOpen, lastSaidAt, messagesOf, noteFor, ownerOf, repoKey,
  standingOf, threadState, ticketWornBy, waitingOn,
} from '../items.mjs';
import { clearNotice, listItems } from '../store.mjs';
import { tabFor, tabsOf } from '../tabs.mjs';
import { GATE_NAMES, STATE_BUCKETS } from '../ui/render-cards.mjs';
import { sameDeckAs, threadWalk } from '../ui/render-pages.mjs';
import { tabCode } from '../ui/render-strip.mjs';

const HELD_ID = /(\/thread\/)?\b(itm_[0-9a-f]{12})\b/g;
const titleOf = (items, id) => items.find((each) => each.id === id)?.title;

/** Plain text with each id of an item the deck holds read as that item's title, for a field drawn as plain text. */
export const plainTitled = (text, items) =>
  String(text ?? '').replace(HELD_ID, (said, _path, id) => titleOf(items, id) ?? said);

// CommonMark 2.4: any ASCII punctuation backslash-escaped reads as itself, so a title is never markup inside its link.
const escaped = (title) => String(title).replace(/\s*[\r\n]+\s*/g, ' ').replace(/[!-/:-@[-`{-~]/g, '\\$&');

// A code span or fence, where markdown draws a link's source as written: the title goes in plain there.
const CODE = /(`+)[\s\S]*?\1/g;

const linked = (prose, items) =>
  prose.replace(HELD_ID, (said, path, id, at) => {
    const title = titleOf(items, id);
    // A path inside a written link or URL (`](/thread/<id>)`, `https://…/thread/<id>`) stays as written.
    if (title === undefined || (path && at > 0 && !/\s/.test(prose[at - 1]))) return said;
    return `[${escaped(title)}](/thread/${id})`;
  });

/**
 * Markdown with each id of an item the deck holds written as a link to its thread, the title its text (A4), as the
 * page's `withTitles` chip opens it; an id not held stays as written, and inside code the title stays plain.
 */
export function titled(text, items) {
  const source = String(text ?? '');
  let out = '';
  let from = 0;
  for (const code of source.matchAll(CODE)) {
    out += linked(source.slice(from, code.index), items) + plainTitled(code[0], items);
    from = code.index + code[0].length;
  }
  return out + linked(source.slice(from), items);
}

/** The ticket line of `renderTicketStanding`, as words: the ticket's title and where it stands; a card's too (A2). */
export function ticketLineOf(item, items, lanes) {
  const ticket = item.kind === KIND_TICKET ? undefined : ticketWornBy(item, items);
  if (!ticket) return undefined;
  const coPilot = typeof ticket.repo === 'string' ? lanes.coPilots[repoKey(ticket.repo)] ?? null : null;
  const standing = standingOf(ticket, items, coPilot);
  return `${ticket.title} ${standing === 'paused' ? `paused on ${waitingOn(ticket, items)}` : standing}`;
}

const kindOf = (item) =>
  (item.kind === KIND_USER ? 'user generated' : GATE_NAMES[item.kind] ?? item.kind) + (isBlocking(item) ? ' · blocking' : '');

const byOf = (message) =>
  message.from === 'user' ? 'you' : message.from === 'deck' || message.author === 'deck' ? 'deck' : message.author ?? 'pilot';

const step = (item) => (item ? { id: item.id, title: item.title } : undefined);

/** `query` is `{ id, all }`; null for an id the deck does not hold. */
export function threadView(reads, { id, all = false }) {
  const { items, lanes } = reads;
  const item = items.find((each) => each.id === id);
  if (!item) return null;
  const tabs = tabsOf(reads.runs, items, reads.numbers, reads.agents, reads.added, lanes);
  const tab = tabFor(tabs, item.repo);
  const { prev, next, at, list } = threadWalk(item, items, all, sameDeckAs(tabs, tab, item));
  const state = threadState(item);
  return {
    title: item.title,
    kindLine: {
      accent: accentOf(item, items),
      state,
      tone: STATE_BUCKETS[state] ?? 'waiting',
      kind: kindOf(item),
      at: lastSaidAt(item),
      standing: ticketLineOf(item, items, lanes),
      owner: ownerOf(item),
    },
    // `run` is the owning deck's address, as the page's way back (`hrefFor(tab)`) carries it: Escape goes there.
    nav: {
      prev: step(prev),
      code: tab ? tabCode(tab) : undefined,
      run: tab ? tab.repo : null,
      next: step(next),
      position: at === -1 ? undefined : `${at + 1}/${list.length}`,
    },
    typeNote: noteFor(item) ?? undefined,
    body: titled(item.body, items),
    messages: messagesOf(item).map((message) => ({ by: byOf(message), at: message.repliedAt, text: titled(message.text, items) })),
    resolution: isOpen(item) ? undefined : titled(item.resolution, items),
    // A steps thread's list, with Done while it is open (L5): drawn by the thread region, not the reply box.
    ...(item.kind === KIND_STEPS ? { steps: { texts: (item.steps ?? []).map((each) => String(each?.text ?? '')), open: isOpen(item) } } : {}),
    archived: false,
  };
}

/**
 * The user at a thread has seen its close (spec 8, L6), as `GET /thread/<id>` says: its notice goes and
 * `announce` runs once; a thread with no notice, or not on the deck, writes nothing.
 */
export function seeThread(id, announce) {
  if (listItems().find((each) => each.id === id)?.notice === undefined) return;
  clearNotice(id);
  announce();
}

export default ({ reads, query }) => (query.screen === 'thread' ? threadView(reads, query) : null);
