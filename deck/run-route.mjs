/**
 * `POST /run { id, print, back? }` and `POST /run/stop { id, back? }` (run-from-deck spec 2, 5, 7): the user's press on
 * a Run card, from the deck's own page only, so an absent Origin, which other writes let through for curl, is refused.
 * These two are the only way a command starts or is stopped: no reply, close or tool comes here. Its own module so the
 * route table stays under the deck's line bar.
 */

import { pressRun, stopRun } from './run-command.mjs';
import { THREAD_PATH, announceChange, backPath, landRefusedPress, readFormBody, send } from './server-wait.mjs';
import { listItems } from './store.mjs';

export const RUN_ROUTES = ['/run', '/run/stop'];

/**
 * Whether a write came from the deck's own page: an Origin present and matching the
 * Host. Stricter than `isTrustedOrigin`, which lets an absent Origin through for curl
 * and the stdio client; the writes that change a whole deck take neither.
 */
export const fromOwnPage = (request) => request.headers.origin === `http://${request.headers.host}`;

/** No page of the deck shows inside another (spec 11), where a press could be drawn under something else. Set before any route answers. */
export function noFraming(response) {
  response.setHeader('x-frame-options', 'DENY');
  response.setHeader('content-security-policy', "frame-ancestors 'none'");
  return response;
}

export async function runRoute(request, response, pathname) {
  if (!fromOwnPage(request)) return send(response, 403, 'text/plain; charset=utf-8', "a command is only run or stopped from the deck's own page\n");
  const form = await readFormBody(request, 'that press');
  const id = form.get('id');
  try {
    if (pathname === '/run') pressRun(id, form.get('print'), { announce: announceChange });
    // Not waited for: Stop can take 10 seconds, and the card says it was pressed.
    else stopRun(id).catch((err) => console.error(`[deck] the Stop on ${id} failed:`, err));
  } catch (err) {
    return landRefusedPress(request, response, listItems().find((each) => each.id === id), err);
  }
  response.writeHead(303, { location: backPath(form.get('back')) ?? `${THREAD_PATH}${encodeURIComponent(String(id))}`, 'cache-control': 'no-store' });
  return response.end();
}
