/**
 * The start's digests (resume-handed-needs spec 4, L5, A1): each open thread of a directory that holds a user message,
 * is not owed, and is crew-owned or longer than 5 messages, as 3 lines: a header, the user's last words as saved, and
 * a gist, the newest agent message's first line (A1, deterministic: no model reads the thread). Computed here and
 * served on `GET /api/record`, because the hooks are CommonJS and cannot import `items.mjs`. Pure over `items`.
 */

import { KIND_TICKET, KIND_USER, isOpen, isRecord, messagesOf, newestSaidFirst, ownerOf, sameRepo, threadState } from './items.mjs';
import { userWords } from './owed.mjs';

/** At most this many digests; the rest by id (spec 4). */
const MAX_DIGESTS = 10;
/** A pilot-owned thread is digested past this many messages, the post among them. */
const LONG_PAST = 5;
const HEAD_CHARS = 200;
/** The user's words up to this many characters as saved, then `[…clipped, read <id>]` (L4's shape). */
const SAID_CHARS = 300;
const GIST_CHARS = 160;

/** `text` cut to `limit` characters, the last one `…` when cut. */
const cut = (text, limit) => {
  const chars = [...text];
  return chars.length > limit ? `${chars.slice(0, limit - 1).join('')}…` : text;
};

/** The thread as messages: the post first, the user's when the user opened it, then the replies. */
const messagesWithPost = (item) =>
  [{ from: item.kind === KIND_USER ? 'user' : 'agent', text: item.body }, ...messagesOf(item)];

/** Whether the start digests `item` for `repo`, `owedIds` the ids already in the owed block. */
function isDigested(item, repo, owedIds) {
  if (!isOpen(item) || isRecord(item) || item?.kind === KIND_TICKET || !sameRepo(item?.repo, repo)) return false;
  if (owedIds.has(item.id)) return false;
  const messages = messagesWithPost(item);
  if (!messages.some((message) => message?.from === 'user')) return false;
  return ownerOf(item) !== 'pilot' || messages.length > LONG_PAST;
}

/** One digest: the header, the user's last words verbatim up to SAID_CHARS, and the gist line (A1): a deck line is no agent's. */
function digestOf(item) {
  const messages = messagesWithPost(item);
  const head = `${item.id} ${item.kind} ${ownerOf(item)} ${threadState(item)} ${messages.length} msgs: ${String(item.title ?? '').replace(/\s+/g, ' ').trim()}`;
  const agent = messages.findLast((message) => message?.from !== 'user' && message?.from !== 'deck' && message?.author !== 'deck' && typeof message?.text === 'string' && message.text.trim());
  const firstLine = agent ? agent.text.split(/\r?\n/).find((line) => line.trim()).trim() : '';
  return {
    id: item.id,
    head: cut(head, HEAD_CHARS),
    said: userWords(messages.findLast((message) => message?.from === 'user').text, item.id, SAID_CHARS),
    gist: cut(firstLine, GIST_CHARS),
  };
}

/**
 * `repo`'s digests, the newest MAX_DIGESTS by when each last heard anything, and the ids of the rest in `more`, newest
 * first. A thread in `owed` (`owedThreadsOf`'s rows) is never digested: the owed block quotes it already.
 */
export function digestsOf(items, repo, owed) {
  const owedIds = new Set((Array.isArray(owed) ? owed : []).map((row) => row?.id));
  const chosen = items.filter((item) => isDigested(item, repo, owedIds)).sort(newestSaidFirst);
  return {
    digests: chosen.slice(0, MAX_DIGESTS).map(digestOf),
    more: chosen.slice(MAX_DIGESTS).map((item) => item.id),
  };
}
