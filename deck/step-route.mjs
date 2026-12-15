/**
 * `POST /step { id, n, done: "1"|"0", back? }` (fewest-user-steps L5): the user's tick on one human step, a plain form
 * post from the thread page or its card. Behind `isTrustedOrigin` like every write, which the route table checks
 * before this is reached, as `/close` is. A refusal lands on the thread with its reason when the browser navigated,
 * else the 400 every refused write gets. Its own module so the route table stays under the deck's line bar.
 */

import { THREAD_PATH, announceChange, backPath, landRefusedPress, readFormBody } from './server-wait.mjs';
import { DeckRefusal, listItems, tickStep } from './store.mjs';

/** The form's `done`, `"1"` or `"0"`; anything else is refused rather than read as either. */
const DONE = new Map([['1', true], ['0', false]]);

export async function stepRoute(request, response) {
  const form = await readFormBody(request, 'that tick');
  const id = form.get('id');
  try {
    const done = DONE.get(form.get('done'));
    if (done === undefined) throw new DeckRefusal('a tick posts done as 1 or 0');
    const n = form.get('n');
    tickStep(id, /^[1-9][0-9]?$/.test(n ?? '') ? Number(n) : Number.NaN, done);
  } catch (err) {
    return landRefusedPress(request, response, listItems().find((item) => item.id === id), err);
  }
  announceChange('step');
  response.writeHead(303, {
    location: backPath(form.get('back')) ?? `${THREAD_PATH}${encodeURIComponent(String(id ?? ''))}`,
    'cache-control': 'no-store',
  });
  return response.end();
}
