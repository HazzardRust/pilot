/**
 * The two ways to pause the deck (deck-message-events spec 7), each one `setPause`: `POST /pause { pause: on|off, back? }`,
 * the user's press, taken from the deck's own page only (`ownPage`, the table's `fromOwnPage`) as Weekly alerts is; and
 * `POST /api/pause { pause: on|off }`, the pilot's on the user's word, behind the bearer the route table checks before
 * this is reached. Its own module so the route table stays under the deck's line bar.
 */

import { setPause } from './deck-pause.mjs';
import { announceChange, backPath, readFormBody, readJsonBody, send, sendJson } from './server-wait.mjs';
import { DeckRefusal } from './store-core.mjs';

/** Sets the pause `asked` spells and tells every open page; anything but `on` or `off` is refused and writes nothing. */
function pauseAs(asked, by) {
  if (asked !== 'on' && asked !== 'off') throw new DeckRefusal('the pause is on or off');
  const pause = setPause(asked === 'on', by);
  announceChange('pause');
  return pause;
}

export async function pauseRoute(request, response, { api, ownPage }) {
  if (api) {
    const pause = pauseAs((await readJsonBody(request))?.pause, 'pilot');
    return sendJson(response, 200, pause ? { paused: true, at: pause.at } : { paused: false });
  }
  if (!ownPage) {
    return send(response, 403, 'text/plain; charset=utf-8', "the deck is only paused from its own page\n");
  }
  const form = await readFormBody(request, 'that pause');
  pauseAs(form.get('pause'), 'user');
  response.writeHead(303, { location: backPath(form.get('back')) ?? '/', 'cache-control': 'no-store' });
  return response.end();
}
