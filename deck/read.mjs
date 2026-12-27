/**
 * Which items a read returns (audit-f1-f7 L1): the one selection `deck_read` makes,
 * kept in one place so every reader of the deck picks the same items the same way.
 * Its one read past `items` is an id they lack, looked up in the archive (store-durability S5).
 */

import { KIND_REPORT, KIND_TICKET, isOpen, messagesOf, ownerOf, threadState } from './items.mjs';
import { answeredBy } from './items-answer.mjs';
import { mediaLines } from './media-lines.mjs';
import { DeckRefusal, archivedItem } from './store.mjs';
import { MAX_READ_ITEMS } from './tools.mjs';

/**
 * `id` names one thread: that thread alone, or a refusal naming it. Without one,
 * the newest `limit` of `items`, only the unresolved ones when `open` is set.
 * `brief` shapes each into its `briefLine`: the same items, none of their text.
 * Otherwise every item comes back as its `windowOf` `messages` (session-row spec 9).
 */
export function selectItems(items, { id, open = false, limit = MAX_READ_ITEMS, brief, messages } = {}) {
  const chosen = pick(items, id, open, limit);
  return brief ? chosen.map(briefLine) : chosen.map((item) => withMediaLines(windowOf(item, messages)));
}

/** A message's `files` as an agent reads them (deck-media S4): `fileLines`, a path and a head each, never the descriptors (N2). */
function shown(message) {
  if (!Array.isArray(message?.files) || message.files.length === 0) return message;
  const { files, ...rest } = message;
  return { ...rest, fileLines: mediaLines(files) };
}

/** An item as a read hands it over: its post's files and each reply's as `mediaLines`; the stored item is not changed. */
export function withMediaLines(item) {
  const post = shown(item);
  return Array.isArray(item?.replies) ? { ...post, replies: item.replies.map(shown) } : post;
}

/** An open read keeps at most this many reports, the newest (reports-out-of-start spec 2, L3). */
export const REPORT_CAP = 3;
/** A ticket body a positive window cuts to this many chars, marked `bodyClipped` (spec 5, A1, L6). */
export const BODY_CLIP = 1200;

/** With no `messages`, a thread shorter than this comes back whole (session-row spec 5). */
const WHOLE_UNDER = 5;
/** ...and a longer one as this many of its latest messages. */
const DEFAULT_WINDOW = 5;

/**
 * The messages of a thread a read shows (L3, L4): the post is message 1, then the replies.
 * `N` is the last N, `-N` the first N, `'all'` the whole. A window that leaves nothing out
 * is the item as it is; one that does carries `window` and drops `body` when the post is
 * outside it. Title, kind, state and owner always stay.
 */
export function windowOf(item, messages) {
  const replies = messagesOf(item);
  const total = 1 + replies.length;
  const asked = messages ?? (total < WHOLE_UNDER ? 'all' : DEFAULT_WINDOW);
  if (asked === 'all' || Math.abs(asked) >= total) return asked > 0 ? clipped(item) : item;
  if (asked < 0) {
    return { ...item, replies: replies.slice(0, -asked - 1), window: { shown: -asked, total, left: 'latest' } };
  }
  const { body: _post, ...rest } = item;
  const kept = unanswered(item, replies.length - asked);
  const shown = [...kept.map((index) => replies[index]), ...replies.slice(-asked)];
  const window = { shown: asked, total, left: 'earliest' };
  if (kept.length) window.kept = kept.map((index) => replies[index].seq);
  return { ...rest, replies: shown, window };
}

/** Indexes before `end` of the user replies handed over that their owner has not answered (lost-reply-recovered). */
function unanswered(item, end) {
  const owner = ownerOf(item);
  return messagesOf(item)
    .slice(0, Math.max(end, 0))
    .flatMap((reply, index) => (reply?.from === 'user' && reply.deliveredAt && !answeredBy(item, index, owner) ? [index] : []));
}

/** A ticket whose body is past BODY_CLIP, cut to it and marked with its full length; any other item as it is (L6). */
function clipped(item) {
  if (item.kind !== KIND_TICKET || typeof item.body !== 'string' || item.body.length <= BODY_CLIP) return item;
  return { ...item, body: item.body.slice(0, BODY_CLIP), bodyClipped: item.body.length };
}

function pick(items, id, open, limit) {
  if (id !== undefined) {
    // An id the live store lacks may name an archived thread, read-only (store-durability spec 8, A2).
    const item = items.find((candidate) => candidate.id === id) ?? archivedItem(id);
    if (!item) throw new DeckRefusal(`no item ${id} to read`);
    return [item];
  }
  return open ? openWindow(items, limit).items : items.slice(-limit);
}

/** At most this many ids of the open threads a capped read left out (resume-handed-needs spec 5, L6). */
const LEFT_OUT_IDS = 20;

/**
 * The open read: the open items with only the newest REPORT_CAP reports (reports-out-of-start spec 2, L3),
 * the newest `limit` of them. `leftOut` names the non-report ones the limit cut, newest first; absent when none.
 * `shownIds`, the ids a read returns beside the window, are never named left out.
 */
export function openWindow(items, limit, shownIds = new Set()) {
  const reports = items.filter((item) => isOpen(item) && item.kind === KIND_REPORT).slice(-REPORT_CAP);
  const open = items.filter((item) => isOpen(item) && (item.kind !== KIND_REPORT || reports.includes(item)));
  const cut = open.slice(0, Math.max(open.length - limit, 0)).filter((item) => item.kind !== KIND_REPORT && !shownIds.has(item.id));
  const result = { items: open.slice(-limit) };
  if (cut.length) result.leftOut = { count: cut.length, ids: cut.slice(-LEFT_OUT_IDS).reverse().map((item) => item.id) };
  return result;
}

/** One item as a scan of the deck needs it (spec 2): no body and no messages, only how many. */
function briefLine(item) {
  return {
    id: item.id,
    kind: item.kind,
    state: threadState(item),
    owner: ownerOf(item),
    replies: messagesOf(item).length,
    title: item.title,
  };
}
