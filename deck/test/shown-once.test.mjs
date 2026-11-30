/**
 * deck-view-worker S4: `shownOf` asks `isBehind` once per card rather than per sort comparison, and draws the same
 * cards in the same order as the definition asked per comparison (nothing-hidden L1). The deck is seeded through
 * the store's own writers with every queued kind under every ticket standing, as nothing-hidden's sweep is.
 */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

import { KIND_CHAT, KIND_GATE1, KIND_GATE2, KIND_SIGNOFF, KIND_STEPS, KIND_USER, POSTABLE_KINDS, SIGN_OFF, isBehind, isStanding } from '../items.mjs';
import { addReply, listItems, postItem } from '../store.mjs';
import { queueOf, shownOf } from '../status.mjs';
import { aTicket, postStored, takeLive, tempDeck } from '../testUtils.mjs';

const REPO = path.resolve('D:/work/pilot');
const OWED_KINDS = [KIND_GATE1, KIND_GATE2, KIND_SIGNOFF, KIND_STEPS];
const QUEUED_KINDS = [...POSTABLE_KINDS, KIND_USER].filter((kind) => kind !== KIND_CHAT && !isStanding({ kind }));

/** `shownOf` as nothing-hidden first wrote it: `isBehind` asked again on every comparison. */
function shownAskedPerComparison(queue, items) {
  const rank = (item) => (item.kind === KIND_USER ? 2 : 0) + (isBehind(item, items) ? 1 : 0);
  return queue.filter((item) => OWED_KINDS.includes(item.kind) || !isBehind(item, items)).sort((a, b) => rank(a) - rank(b));
}

test('the cards are the same with each card asked once', (t) => {
  tempDeck(t);
  const landing = takeLive(aTicket('Landing', 'green').id);
  addReply(postItem({ kind: KIND_GATE2, title: 'Gate 2', body: 'Walk it.', repo: REPO, pr: '#250', sha: '0305827', ticket: landing.id }).id, SIGN_OFF);
  const inHand = takeLive(aTicket('In hand', 'green').id);
  const standings = [inHand, landing, aTicket('Parked', 'green'), aTicket('Parked red', 'red'), aTicket('Co-pilot', 'yellow'), undefined];
  for (const ticket of standings) {
    for (const kind of QUEUED_KINDS) postStored({ kind, title: `${kind} on ${ticket?.title ?? 'nothing'}`, body: 'Waiting.', repo: REPO, ...(ticket && { ticket: ticket.id }) });
  }
  const items = listItems();
  const queue = queueOf(items);

  const cards = shownOf(queue, items).map((item) => item.id);

  assert.ok(queue.length > 40 && cards.length < queue.length, `a queue with a fold (${cards.length} of ${queue.length})`);
  assert.deepEqual(cards, shownAskedPerComparison(queue, items).map((item) => item.id));
});
