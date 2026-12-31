/** A run record keeps its ticket while that ticket's work goes on (stop-dev-servers spec 11). The store is real. */

import './no-open.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { readDeck, writeDeck } from '../store-core.mjs';
import { deckSnapshot } from '../store-snapshot.mjs';
import { registerRun, setSlices } from '../store.mjs';
import { postStored, shapedTicketBody, tempDeck } from '../testUtils.mjs';
import { dueTickets } from '../ticket-servers.mjs';

const SLUG = 'x';
const REPO = process.cwd();
const RESOLVED = '2027-01-01T00:00:00.000Z';

const aTicket = () => postStored({ kind: 'ticket', title: 'a job', body: shapedTicketBody(), repo: REPO, state: 'green' }).id;

const change = (edit) => {
  const deck = readDeck();
  edit(deck, (id) => deck.items.find((item) => item.id === id));
  writeDeck(deck);
};
const close = (id) => change((_, item) => Object.assign(item(id), { resolvedAt: RESOLVED, state: 'closed' }));
const naming = (kind, ticket, fields) => change((deck) => deck.items.push({ id: `itm_${kind}`, kind, ticket, repo: REPO, title: kind, body: '', postedAt: RESOLVED, ...fields }));

const status = (ticket, row = 'S1') =>
  setSlices(registerRun({ repo: REPO, pid: process.pid }).id, [{ slice: row, state: 'building' }], undefined, { slug: SLUG, ticket });
const stored = () => deckSnapshot().records.find((entry) => entry.record.slug === SLUG).record;

/** A deck whose record of `x` is ticket B's, and another ticket A. */
function setUp(t) {
  tempDeck(t);
  const [a, b] = [aTicket(), aTicket()];
  status(b);
  return { a, b };
}

const refuses = ({ a, b }) => {
  const before = structuredClone(stored());
  assert.throws(() => status(a, 'S9'), (err) => err.message.includes(`record of ${SLUG}`) && err.message.includes(b));
  assert.deepEqual(stored(), before);
};

test("a live run's record keeps its ticket", (t) => {
  refuses(setUp(t));
});

const STILL_GOING = {
  'a walkthrough open': (b) => naming('walkthrough', b),
  'a landing queued': (b) => naming('gate2', b, { resolvedAt: RESOLVED, landing: { state: 'queued' } }),
  'a landing running': (b) => naming('gate2', b, { resolvedAt: RESOLVED, landing: { state: 'running' } }),
};

for (const [what, make] of Object.entries(STILL_GOING)) {
  test(`work still going on counts: a closed ticket with ${what}`, (t) => {
    const ids = setUp(t);
    close(ids.b);
    make(ids.b);
    refuses(ids);
  });
}

const PASSES = {
  'the same ticket': ({ b }) => b,
  'no ticket sent': () => undefined,
  "B's work over": ({ a, b }) => {
    close(b);
    naming('walkthrough', b, { resolvedAt: RESOLVED });
    naming('gate2', b, { resolvedAt: RESOLVED, landing: { state: 'landed' } });
    return a;
  },
  'B no longer on the deck': ({ a, b }) => {
    change((deck) => { deck.items = deck.items.filter((item) => item.id !== b); });
    return a;
  },
  'B merged into another ticket': ({ a, b }) => {
    close(b);
    change((_, item) => { item(b).mergedInto = a; });
    naming('walkthrough', b);
    return a;
  },
  "A's own signed plan naming the slug": ({ a }) => {
    change((_, item) => { item(a).plan = { slug: SLUG }; });
    return a;
  },
};

for (const [what, sent] of Object.entries(PASSES)) {
  test(`what is legitimate still passes: ${what}`, (t) => {
    const ids = setUp(t);
    const ticket = sent(ids);
    status(ticket, 'S2');
    assert.equal(stored().ticket, ticket ?? ids.b);
    assert.ok(stored().slices.some((row) => row.slice === 'S2'));
  });
}

test('what is legitimate still passes: a record with no ticket yet', (t) => {
  tempDeck(t);
  const a = aTicket();
  status(undefined);
  status(a, 'S2');
  assert.equal(stored().ticket, a);
});

test("the record cannot hand a run's servers to a stopped ticket", (t) => {
  const { a, b } = setUp(t);
  close(a);
  assert.throws(() => status(a));
  const due = dueTickets(deckSnapshot(), { now: Date.now(), quietSince: new Map(), heardSince: () => false });
  assert.deepEqual(due.filter((job) => job.ticket === a || job.ticket === b), []);
});

/** The refusal of a closed ticket says it is closed, and nothing about another's work. */
const refusesClosed = (a) => {
  const before = structuredClone(stored());
  assert.throws(() => status(a, 'S9'), (err) => err.message.includes(`ticket ${a} is closed`) && !err.message.includes('work goes on'));
  assert.deepEqual(stored(), before);
};

test("a closed ticket's signed plan takes no record from a holder whose work goes on", (t) => {
  const ids = setUp(t);
  change((_, item) => { item(ids.a).plan = { slug: SLUG }; });
  close(ids.a);
  refuses(ids);
});

test('a closed ticket takes no record that names no ticket', (t) => {
  tempDeck(t);
  const a = aTicket();
  close(a);
  status(undefined);
  refusesClosed(a);
});

test("a closed ticket takes no record whose holder's work is over", (t) => {
  const { a, b } = setUp(t);
  close(a);
  close(b);
  refusesClosed(a);
});

test('a closed ticket takes a slug that has no record yet', (t) => {
  tempDeck(t);
  const a = aTicket();
  close(a);
  status(a);
  assert.equal(stored().ticket, a);
});

test('a closed ticket whose signed plan names the slug takes a free record', (t) => {
  tempDeck(t);
  const a = aTicket();
  change((_, item) => { item(a).plan = { slug: SLUG }; });
  close(a);
  status(undefined);
  status(a, 'S2');
  assert.equal(stored().ticket, a);
});
