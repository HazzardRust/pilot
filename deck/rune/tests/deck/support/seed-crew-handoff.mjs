/**
 * Seeds a scratch store with an open crew handoff naming `ticket`, and prints its id: the one thread that asks
 * nothing and can name a ticket, so it folds behind a queued one (stuck-stash S4). Written to the store because the
 * deck closes a crew handoff posted on a ticket that is not live. Never the user's store: `dir` is required.
 *
 *   node seed-crew-handoff.mjs <dir> <repo> <ticket>
 */

const [dir, repo, ticket] = process.argv.slice(2);
if (!dir || !repo || !ticket) {
  console.error('usage: node seed-crew-handoff.mjs <dir> <repo> <ticket>');
  process.exit(2);
}
// Before the store loads, so every read and write lands in the scratch dir.
process.env.PILOT_DECK_DIR = dir;

const { newItemId, readDeck, writeDeck } = await import('../../../../store-core.mjs');

const deck = readDeck();
const handoff = { id: newItemId(), kind: 'crew-handoff', title: 'Behind', body: 'Waiting.', repo, ticket, postedAt: new Date().toISOString(), replies: [] };
deck.items.push(handoff);
writeDeck(deck);
console.log(handoff.id);
