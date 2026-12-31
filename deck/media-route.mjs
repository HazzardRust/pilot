/**
 * The media routes (deck-media §3 API table, L3, L4, ADR 0297). `route` in `server-routes.mjs` has checked the Host, the
 * Origin of a write and the deck secret before either is reached, so neither is exempt from the guard.
 *
 * - `POST /api/media?item=<id>&name=<n>`: the request body is the file's bytes, `Content-Length` required. 201 with the
 *   descriptor, or the refusal's status with `{ error }`, one plain sentence (§2a).
 * - `GET /media/<owner>/<med_id>.<ext>`: the file, found from the URL alone through `parseMediaUrl`, never by a
 *   store read. The path is taken still percent-encoded, so `..%2F` is text the patterns refuse, not a separator. A
 *   `Range` gets 206 and only that span, streamed (S5), one it cannot serve 416; HEAD answers the same headers, no body.
 *   A download-only file (kind `file`) is `application/octet-stream` and an attachment, whatever its bytes say. The header
 *   names no file: the page's link does, and user text never enters a header (ADR 0318).
 */

import fs from 'node:fs';
import { pipeline } from 'node:stream/promises';

import { isOpen } from './items.mjs';
import { KINDS } from './media-limits.mjs';
import { MediaRefusal, descriptorsFor, ingest, openMedia, parseMediaUrl } from './media-store.mjs';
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

/**
 * The one byte span a `Range` header names in a file of `size` bytes: `{ start, end }` inclusive, or null when the deck
 * cannot serve it (S5). Only `bytes=a-b`, `bytes=a-` and `bytes=-n`; several spans, another unit or a span starting past
 * the end are null, and the route answers 416. An end past the file is cut to its last byte (RFC 9110 §14.1.2).
 */
function spanOf(header, size) {
  const match = /^bytes=(\d{0,15})-(\d{0,15})$/.exec(header);
  if (!match || (match[1] === '' && match[2] === '')) return null;
  if (match[1] === '') {
    const suffix = Number(match[2]);
    return suffix > 0 && size > 0 ? { start: Math.max(0, size - suffix), end: size - 1 } : null;
  }
  const start = Number(match[1]);
  const end = match[2] === '' ? size - 1 : Math.min(Number(match[2]), size - 1);
  return start < size && start <= end ? { start, end } : null;
}

/** Answers a media GET or HEAD; `at` is `parseMediaUrl`'s answer, null for a path outside the layout. */
async function serve(request, response, at) {
  const found = at && openMedia(at.owner, `${at.id}.${at.ext}`);
  if (!found) {
    response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
    return response.end('no such file on the deck\n');
  }
  const headers = {
    ...(KINDS[at.ext].kind === 'file'
      ? { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment' }
      : { 'content-type': found.type }),
    'accept-ranges': 'bytes',
    'x-content-type-options': 'nosniff',
    'cache-control': 'private, max-age=31536000, immutable',
    'content-security-policy': "default-src 'none'; frame-ancestors 'none'; sandbox",
  };
  const range = request.headers.range;
  const span = range === undefined ? { start: 0, end: found.size - 1 } : spanOf(range, found.size);
  if (!span) {
    response.writeHead(416, { ...headers, 'content-range': `bytes */${found.size}`, 'content-length': 0 });
    return response.end();
  }
  const length = found.size === 0 ? 0 : span.end - span.start + 1;
  if (range === undefined) response.writeHead(200, { ...headers, 'content-length': length });
  else response.writeHead(206, { ...headers, 'content-length': length, 'content-range': `bytes ${span.start}-${span.end}/${found.size}` });
  if (request.method === 'HEAD' || length === 0) return response.end();
  // Only the span is read off the disk, streamed; a reader gone mid-file ends the pipe, theirs to retry, not a deck failure.
  return pipeline(fs.createReadStream(found.path, { start: span.start, end: span.end }), response).catch(() => {});
}

/** Answers the media routes; true when it answered, false when the request is someone else's. */
export function mediaRoute(request, response, pathname, query) {
  if (request.method === 'POST' && pathname === '/api/media') return upload(request, response, query).then(() => true);
  if ((request.method === 'GET' || request.method === 'HEAD') && pathname.startsWith('/media/')) {
    return serve(request, response, parseMediaUrl(pathname)).then(() => true);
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
