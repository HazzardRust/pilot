/**
 * The thread screen's `thread` and `nav` regions as data (rune-deck-ui S8, spec 2, 11): what
 * `renderThreadPage` draws, with every label resolved here (L2) and the body and messages left as
 * markdown with ids read as titles (L8), so the Rune deck draws them with `rune-kit`'s `Markdown`.
 * `threadView` is pure; `seeThread` is the one write, the notice clear `GET /thread/<id>` makes.
 */
import { labelOf, wordsOf } from '../../hooks/lib/deck-events.js';
import { itemNamed } from '../item-index.mjs';
import {
  KIND_REPORT, KIND_SIGNOFF, KIND_STEPS, KIND_TICKET, KIND_USER, KIND_WALKTHROUGH, accentOf, authorKind, isBlocking, isGate, isOpen, lastSaidAt, messagesOf, noteFor, ownerOf, repoKey,
  standingOf, threadState, ticketWornBy, waitingOn,
} from '../items.mjs';
import { seenChain } from '../items-pass.mjs';
import { runCard } from '../run-post.mjs';
import { archivedItem, clearNotice, deckSnapshot } from '../store.mjs';
import { tabFor } from '../tabs.mjs';
import { holdsUpWords } from '../waiting.mjs';
import { stepCommandWord } from '../walkthrough-shape.mjs';
import { GATE_NAMES, STATE_BUCKETS, chainNote, stepsKind, stepsOwedOf } from '../ui/render-cards.mjs';
import { sameDeckAs, threadWalk } from '../ui/render-pages.mjs';
import { askedOf, foldsSteps, gateEvidence, lessonSource, skippedOf } from '../ui/render-parts.mjs';
import { fenced } from '../ui/markdown.mjs';
import { openWalkIn, tabsIn } from './derived.mjs';

// An id, alone or as a thread's path; or a whole web address, taken first and kept as typed: a title put in place
// of its path leaves an address that goes nowhere (links-open spec 6).
const HELD_ID = /https?:\/\/[^\s<]*|(\/thread\/)?\b(itm_[0-9a-f]{12})\b/g;
const titleOf = (items, id) => (id === undefined ? undefined : itemNamed(items, id)?.title);

/** Plain text with each id of an item the deck holds read as that item's title, for a field drawn as plain text. */
export const plainTitled = (text, items) =>
  String(text ?? '').replace(HELD_ID, (said, _path, id) => titleOf(items, id) ?? said);

// CommonMark 2.4: any ASCII punctuation backslash-escaped reads as itself, so a title is never markup inside its link.
const escaped = (title) => String(title).replace(/\s*[\r\n]+\s*/g, ' ').replace(/[!-/:-@[-`{-~]/g, '\\$&');

// A title's leading `<Word>:` is dropped from its link text when the prose just before the id already ends with it.
const withoutSaidPrefix = (title, before) => {
  const lead = /^(\S+?:)\s+(?=\S)/.exec(title.trim());
  const said = before.trimEnd();
  if (!lead || !said.endsWith(lead[1])) return title;
  const glued = /\w$/.test(said.slice(0, -lead[1].length));
  return glued ? title : title.trim().slice(lead[0].length);
};

const linked = (prose, items) =>
  prose.replace(HELD_ID, (said, _path, id, at) => {
    const title = titleOf(items, id);
    return typeof title === 'string' && title.trim() !== ''
      ? `[${escaped(withoutSaidPrefix(title, prose.slice(0, at)))}](/thread/${id})`
      : said;
  });

/** Ids in link text read as their escaped titles, never a link inside a link. */
const inLinkText = (text, items) =>
  text.replace(HELD_ID, (said, _path, id) => {
    const title = titleOf(items, id);
    return typeof title === 'string' && title.trim() !== '' ? escaped(title) : said;
  });

// Inline markdown an id must not be linked inside: a code span (its closing run exactly as long as its opening,
// never across a blank line), an autolink, a written link or image, a bare URL.
const INLINE = new RegExp(
  [
    /(?<!`)(?<code>`+)(?!`)(?:(?!\n[ \t]*\n)[\s\S])*?(?<!`)\k<code>(?!`)/.source,
    /<[A-Za-z][A-Za-z0-9+.-]{1,31}:[^\s<>]*>/.source,
    /(?<open>!?\[)(?<text>(?:\\.|[^\]\\\n])*)\](?<dest>\([^)\n]*\))/.source,
    /\b(?:https?:\/\/|www\.)[^\s<]*/.source,
  ].join('|'),
  'g',
);

function inline(prose, items) {
  let out = '';
  let from = 0;
  for (const found of prose.matchAll(INLINE)) {
    const { code, open, text, dest } = found.groups;
    const kept = code ? plainTitled(found[0], items) : open ? `${open}${inLinkText(text, items)}]${dest}` : found[0];
    out += linked(prose.slice(from, found.index), items) + kept;
    from = found.index + found[0].length;
  }
  return out + linked(prose.slice(from), items);
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/**
 * Markdown with each id of an item the deck holds written as a link to its thread, the title its text (A4), as the
 * page's `withTitles` chip opens it. An id not held stays as written; in code (a span, a fence, closed or not, an
 * indented block) the title goes in plain; in a written link's text it is the title escaped, and a destination, a
 * reference definition, an autolink or a web address, in code and link text too, stays as written.
 */
export function titled(text, items) {
  const lines = String(text ?? '').split('\n');
  const out = [];
  let prose = [];
  const flush = () => {
    if (prose.length > 0) out.push(inline(prose.join('\n'), items));
    prose = [];
  };
  let fence = null;
  let blank = true;
  let indented = false;
  for (const line of lines) {
    const opens = FENCE.exec(line);
    if (fence) {
      out.push(plainTitled(line, items));
      const closes = opens && opens[1][0] === fence[0] && opens[1].length >= fence.length && /^\s*$/.test(line.slice(opens[0].length));
      if (closes) fence = null;
    } else if (opens) {
      flush();
      fence = opens[1];
      out.push(plainTitled(line, items));
    } else if (/^( {4}|\t)/.test(line) && (blank || indented) && line.trim() !== '') {
      flush();
      indented = true;
      out.push(plainTitled(line, items));
    } else if (/^ {0,3}\[(?:\\.|[^\]\\])+\]:/.test(line)) {
      flush();
      out.push(line);
    } else {
      prose.push(line);
      indented = indented && line.trim() === '';
    }
    blank = line.trim() === '';
  }
  flush();
  return out.join('\n');
}

/** The ticket line of `renderTicketStanding`, as words: the ticket's title and where it stands. */
function ticketLineOf(item, items, lanes) {
  const ticket = item.kind === KIND_TICKET ? undefined : ticketWornBy(item, items);
  if (!ticket) return undefined;
  const coPilot = typeof ticket.repo === 'string' ? lanes.coPilots[repoKey(ticket.repo)] ?? null : null;
  const standing = standingOf(ticket, items, coPilot);
  const held = holdsUpWords(item, items);
  return `${ticket.title} ${standing === 'paused' ? `paused on ${waitingOn(ticket, items)}` : standing}${held && ` · ${held}`}`;
}

const kindOf = (item) =>
  (item.kind === KIND_USER ? 'user generated' : item.kind === KIND_STEPS ? stepsKind(item) : GATE_NAMES[item.kind] ?? item.kind) + (isBlocking(item) ? ' · blocking' : '');

const byOf = (message) =>
  message.from === 'user' ? 'you' : message.from === 'deck' || message.author === 'deck' ? 'deck' : message.author ?? 'pilot';

/**
 * Who has taken a user's reply and each agent it was then `passed` to, as raw data (L3, `seenChain`), with the
 * `deliveredAt` stamp; Rune words and times it. A pass takes that stamp off, and a passed reply shows no time: `at` is
 * then when it was said, for a Rune that needs one. Undefined for a reply not delivered or with no known kind left.
 */
export function seenOf(message) {
  if (message.from !== 'user') return undefined;
  const { by, passed } = seenChain(message);
  if (by.length === 0) return undefined;
  return { by, at: message.deliveredAt ?? message.repliedAt, ...(passed.length > 0 && { passed }) };
}

/** A message's attachments as S1 stored them (deck-media S6): descriptors only, each url relative to the deck, never bytes. */
export const filesOf = (message) => (Array.isArray(message.files) && message.files.length > 0 ? { files: message.files } : {});

/** A thread beside this one, `name` what the page calls the arrow to it. */
const step = (item, name) => (item ? { id: item.id, title: item.title, name } : undefined);

/**
 * A walkthrough's where and who, and its whole step list (deck-shows-every-ask spec 6, L5): each field
 * as posted, a missing one left out, so Rune draws a URL, login and dir line under the body and then
 * the numbered `screens`, before the messages, `folded` where the page folds them (QA's). `login` names where the account is, never a credential: the
 * store refuses what looks like one before it is held (`store-items.mjs` `refuseCredentials`).
 */
const walkthroughOf = (item) => {
  const steps = (item.screens ?? []).map(String);
  const where = ['shell', 'dir'].map((name) => item[name]).filter((part) => typeof part === 'string').join(' · ');
  return {
    ...Object.fromEntries(['url', 'login', 'dir'].filter((name) => typeof item[name] === 'string').map((name) => [name, item[name]])),
    ...(where === '' ? {} : { where }),
    steps,
    folded: foldsSteps(item),
    // `stepCommandWord` stays here: Rune draws `where` before the steps this marks (fewest-user-steps S7).
    commands: steps.map((step) => stepCommandWord(step) !== null),
  };
};

/** A steps thread's texts, ticks, how many are owed (as the card counts them) and whether it is open, the lists index for index. */
const stepsView = (item) => {
  const steps = Array.isArray(item.steps) ? item.steps : [];
  return { texts: steps.map((each) => String(each?.text ?? '')), done: steps.map((each) => typeof each?.done === 'string'), owed: stepsOwedOf(item).owed, open: isOpen(item) };
};

/** A gate's rows, what its Sign off waits on and what was skipped, each left out where the page draws none. */
const evidenceOf = (item, items) => {
  const gate = isGate(item.kind);
  const [evidence, waitsOn, skipped] = [
    gate ? gateEvidence(item, items) : [],
    gate || item.kind === KIND_SIGNOFF ? askedOf(item, items) : [],
    skippedOf(item, items),
  ];
  return Object.fromEntries(Object.entries({ evidence, waitsOn, skipped }).filter(([, rows]) => rows.length > 0));
};

/**
 * `query` is `{ id, all }`; null for an id the deck does not hold. `archived` is the item read off a month file
 * where the live deck holds none: its thread reads as any other, and `replyView` offers it no box.
 */
export function threadView(reads, { id, all = false }, archived = null) {
  const { items, lanes } = reads;
  const item = itemNamed(items, id) ?? archived;
  if (!item) return null;
  const tabs = tabsIn(reads);
  const tab = tabFor(tabs, item.repo);
  const walk = openWalkIn(reads, tab);
  const { prev, next, at, list } = threadWalk(item, items, all, sameDeckAs(tabs, tab, item), tab ? walk : walk.filter((each) => each.id === id));
  const state = threadState(item);
  const which = all ? 'thread' : 'open thread';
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
      prev: step(prev, `Previous ${which}`),
      code: tab?.name,
      run: tab ? tab.repo : null,
      next: step(next, `Next ${which}`),
      position: at === -1 ? undefined : `${at + 1}/${list.length}`,
    },
    typeNote: noteFor(item) ?? undefined,
    author: item.author === undefined ? 'pilot' : authorKind(item.author),
    // A Run card's body is one line; its command goes under it for a Rune that knows no `run` (run-from-deck E18).
    body: titled(item.body, items) + (item.run ? `\n\n${fenced(item.run.command)}` : ''),
    run: runCard(item, Date.now()) ?? undefined,
    ...filesOf(item), // the post's own files (an agent's deck_post), under the body as a message's are under its words
    chainNote: chainNote(item),
    teaches: lessonSource(item),
    ...evidenceOf(item, items),
    messages: messagesOf(item).map((message) => {
      const seen = seenOf(message);
      // A deck message's label leads its text, so a Rune of any age draws it (deck-message-events A2).
      const label = labelOf(message);
      const text = titled(wordsOf(message), items);
      return { by: byOf(message), at: message.repliedAt, text: label === null ? text : `**${label}**\n\n${text}`, ...(typeof message.pickedUpAt === 'string' && { pickedUpAt: message.pickedUpAt }), ...(seen && { seen }), ...filesOf(message) };
    }),
    resolution: isOpen(item) ? undefined : titled(item.resolution, items),
    closedAt: isOpen(item) ? undefined : item.resolvedAt,
    // A steps thread's list, with Done while it is open (L5): drawn by the thread region, not the reply box. `done` is each
    // step's tick, the user's alone (fewest-user-steps L4), beside its text.
    ...(item.kind === KIND_STEPS ? { steps: stepsView(item) } : {}),
    ...(item.kind === KIND_WALKTHROUGH || (item.kind === KIND_REPORT && (item.url !== undefined || (item.screens ?? []).length > 0))
      ? { walkthrough: walkthroughOf(item) }
      : {}),
    archived: item === archived,
  };
}

/**
 * The user at a thread has seen its close (spec 8, L6), as `GET /thread/<id>` says: its notice goes and
 * `announce` runs once; a thread with no notice, or not on the deck, writes nothing.
 */
export function seeThread(id, announce) {
  // The check reads the shared snapshot (press-read-once L1); the clear stays a write on its own fresh read.
  if (itemNamed(deckSnapshot().items, id)?.notice === undefined) return;
  clearNotice(id);
  announce('thread-seen');
}

// An archived thread is read off its month file only when the live deck holds none (store-durability spec 8).
const archivedOf = ({ items }, id) => (id && !itemNamed(items, id) ? archivedItem(id) : null);

export default ({ reads, query }) => (query.screen === 'thread' ? threadView(reads, query, archivedOf(reads, query.id)) : null);
