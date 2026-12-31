/**
 * `POST /pictures { id, back? }` (walkthrough-pictures S1): the user's press on "Get screenshots for me". It starts an
 * agent, so it is taken from the deck's own page only (`ownPage`, the table's `fromOwnPage`), as Create is: no Origin or
 * another one is refused. Its own module so the route table stays under the deck's line bar.
 */

import { startPictures } from './picture-run.mjs';
import { takesPictures } from './pictures-state.mjs';
import { THREAD_PATH, backPath, readFormBody, send } from './server-wait.mjs';
import { deckSnapshot } from './store-snapshot.mjs';

const refuse = (response, status, why) => send(response, status, 'text/plain; charset=utf-8', `${why}\n`);

export async function picturesRoute(request, response, { ownPage, start = startPictures }) {
  if (!ownPage) return refuse(response, 403, 'screenshots are only asked for from the deck page');
  const form = await readFormBody(request, 'that press');
  const id = form.get('id');
  const item = deckSnapshot().items.find((each) => each?.id === id);
  if (item === undefined) return refuse(response, 404, 'no such thread');
  if (!takesPictures(item)) return refuse(response, 409, 'only an open walkthrough takes screenshots');
  start(id);
  response.writeHead(303, { location: backPath(form.get('back')) ?? `${THREAD_PATH}${encodeURIComponent(id)}`, 'cache-control': 'no-store' });
  return response.end();
}
