/**
 * Prints the cards `deck/view/queue.mjs` sends for one thread of each kind and state its page draws differently, as
 * JSON by name: what the Rune card's tests draw, so no card in them is typed by hand. With a scratch deck's
 * directory it also stores the threads there, for a test that presses one; without, it touches no store.
 *
 *   node cards.mjs [dir]
 */

const [dir] = process.argv.slice(2);
// Before the store loads, so every read and write lands in the scratch dir.
if (dir) process.env.PILOT_DECK_DIR = dir;

const { newItemId, readDeck, writeDeck } = await import('../../../../store-core.mjs');
const {
  HANDOFF_FAILED, KIND_CREW_HANDOFF, KIND_GATE1, KIND_GATE2, KIND_HANDOFF, KIND_QUESTION, KIND_STEPS, KIND_TICKET, KIND_USER,
} = await import('../../../../items.mjs');
const { cardOf } = await import('../../../../view/queue.mjs');

const REPO = 'C:/work/alpha';
const AT = '2026-12-01T00:00:00.000Z';
const item = (kind, title, extra = {}) => ({ id: newItemId(), kind, title, body: 'Words of the body.', repo: REPO, postedAt: AT, replies: [], ...extra });
const said = (text) => ({ from: 'user', text, repliedAt: AT, deliveredAt: AT });

const ticket = item(KIND_TICKET, 'Ship the harbour', { state: 'red' });
const landed = item(KIND_TICKET, 'Landed one', { state: 'green' });
const asked = item(KIND_QUESTION, 'Which port?', { ticket: ticket.id, blocking: true, options: ['4321', '4322'], recommended: '4322' });
const named = {
  blocking: asked,
  answered: item(KIND_QUESTION, 'Which pier?', { options: ['North', 'South'], replies: [said('North')] }),
  gate: item(KIND_GATE1, 'Sign the plan', { ticket: ticket.id, options: ['Sign off', 'Not yet'] }),
  chain: item(KIND_HANDOFF, `Next run: ${ticket.title}`, { next: ticket.id, options: [HANDOFF_FAILED], body: 'one\ntwo\nthree\nfour\nfive\nsix\nseven' }),
  crew: item(KIND_CREW_HANDOFF, 'Context stash', { options: [HANDOFF_FAILED] }),
  steps: item(KIND_STEPS, 'Human steps', { ticket: ticket.id, steps: [{ text: 'One' }, { text: 'Two', done: AT }] }),
  user: item(KIND_USER, 'My own thread'),
  unknown: item('mystery', 'From a newer deck'),
  fenced: item(KIND_QUESTION, 'Run this?', { body: 'first line\nsecond line\n\n```\nnpm ci\n```' }),
  settled: item(KIND_QUESTION, 'Long gone', { options: ['A', 'B'], resolvedAt: AT, resolution: 'Done.' }),
  owed: landed,
};
const gate2 = item(KIND_GATE2, 'Landed gate', { ticket: landed.id, landing: { state: 'landed' }, resolvedAt: AT });
const items = [...Object.values(named), ticket, gate2];
if (dir) {
  const deck = readDeck();
  deck.items.push(...items);
  writeDeck(deck);
}
const lanes = { coPilots: {}, switches: {} };
const tab = { name: 'alpha', repo: REPO };
console.log(JSON.stringify(Object.fromEntries(Object.entries(named).map(([name, each]) =>
  [name, cardOf(each, { items, lanes, tab, back: '/', all: false })]))));
