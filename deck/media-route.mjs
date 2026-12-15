/**
 * The media routes (deck-media §3 API table, L3, L4, ADR NNNN). `route` in `server-routes.mjs` has checked the Host, the
 * Origin of a write and the deck secret before either is reached, so neither is exempt from the guard.
 *
 * - `POST /api/media?item=<id>&name=<n>`: the request body is the file's bytes, `Content-Length` required. 201 with the
 *   descriptor, or the refusal's status with `{ error }`, one plain sentence (§2a).
 * - `GET /media/<owner>/<med_id>.<ext>`: the file, found from the URL alone through `openMedia`'s patterns, never by a
 *   store read. The path is taken still percent-encoded, so `..%2F` is text the patterns refuse, not a separator.
 */

import fs from 'node:fs';
import { pipeline } from 'node:stream/promises';

import { isOpen } from './items.mjs';
import { MediaRefusal, descriptorsFor, ingest, openMedia } from './media-store.mjs';
import { archivedItem, deckSnapshot } from './store.mjs';

const ID = /^itm_[0-9a-f]{12}$/;

/** The owner of an item's media: its ticket when it has one, else the item itself (§4). */
const ownerOf = (item) => (ID.test(String(item.ticket)) ? item.ticket : item.id);

const answer = (response, status, payload) => {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  response.end(JSON.stringify(payload));
};

async function upload(request, response, query) {
  const id = query.get('item') ?? '';
  // A refusal before the body is read drains it, so the browser finishes sending and reads the sentence rather than a
  // reset connection; a body the stream already took is spent, and resuming it is a no-op.
  const refuse = (status, said) => {
    request.resume();
    answer(response, status, { error: said });
  };
  const live = ID.test(id) ? deckSnapshot().items.find((item) => item.id === id) : undefined;
  const item = live ?? (ID.test(id) ? archivedItem(id) : null);
  if (!item) return refuse(404, 'That thread is not on the deck.');
  if (!live || !isOpen(live)) return refuse(409, 'This thread is closed. Reopen it to attach.');
  const declared = request.headers['content-length'];
  if (declared === undefined) return refuse(411, 'The upload gave no size.');
  if (!/^\d{1,12}$/.test(declared)) return refuse(400, 'The upload gave a size the deck cannot read.');
  try {
    const file = await ingest(ownerOf(live), { bytes: request, length: Number(declared), name: query.get('name') }, 'user');
    return answer(response, 201, file);
  } catch (err) {
    if (err instanceof MediaRefusal) return refuse(err.status, err.said);
    throw err;
  }
}

async function serve(response, owner, file) {
  const found = openMedia(owner, file);
  if (!found) {
    response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
    return response.end('no such file on the deck\n');
  }
  response.writeHead(200, {
    'content-type': found.type,
    'content-length': found.size,
    'x-content-type-options': 'nosniff',
    'cache-control': 'private, max-age=31536000, immutable',
    'content-security-policy': "default-src 'none'; sandbox",
  });
  // A reader gone mid-file ends the pipe; that is theirs to retry, not a deck failure.
  return pipeline(fs.createReadStream(found.path), response).catch(() => {});
}

/** Answers the media routes; true when it answered, false when the request is someone else's. */
export function mediaRoute(request, response, pathname, query) {
  if (request.method === 'POST' && pathname === '/api/media') return upload(request, response, query).then(() => true);
  if ((request.method === 'GET' || request.method === 'HEAD') && pathname.startsWith('/media/')) {
    const parts = pathname.split('/');
    return serve(response, parts.length === 4 ? parts[2] : '', parts.length === 4 ? parts[3] : '').then(() => true);
  }
  return false;
}

/**
 * The descriptors a `/reply` form names in `files` (comma-separated ids), from the thread's owner. Throws `MediaRefusal`
 * (a `DeckRefusal`, so a 400) on an unknown id or more than four; an empty field is no files.
 */
export function filesOfForm(form, item) {
  const ids = String(form.get('files') ?? '').split(',').map((id) => id.trim()).filter(Boolean);
  if (ids.length === 0) return [];
  if (!item) throw new MediaRefusal(400, 'A file on this reply is not one this thread holds. Attach it again.');
  return descriptorsFor(ownerOf(item), ids);
}
