/**
 * One lookup table per deck version (deck-in-memory spec 8): the screens and the record answer ask for a thread by
 * its id, or for the threads that name a ticket, thousands of times a draw, and each ask scanned the whole list.
 *
 * A table is held against the frozen array it was built from and goes with it, so a save, which gives a new array,
 * gives a new table and nothing here is ever told to forget. An array that is not frozen may still be edited, so it
 * has none and its callers scan. The lookups below hold that choice: each gives the items a finder must look at, in
 * deck order, and the finder's own test still decides.
 */

import { KIND_TICKET } from './items-bounds.mjs';

const tables = new WeakMap();

function tableOf(items) {
  const table = { byId: new Map(), byTicket: new Map(), tickets: [], live: [], repeated: new Set() };
  for (const item of items) {
    if (!item) continue;
    if (!table.byId.has(item.id)) table.byId.set(item.id, item); // the first of one id, as `find` has it
    else table.repeated.add(item.id);
    const naming = table.byTicket.get(item.ticket);
    if (naming) naming.push(item);
    else table.byTicket.set(item.ticket, [item]);
    if (item.kind !== KIND_TICKET) continue;
    table.tickets.push(item);
    if (item.live === true) table.live.push(item);
  }
  return table;
}

/** `items`' table, built once and kept while the array is; null for an array that is not frozen. */
export function indexOf(items) {
  if (!Object.isFrozen(items)) return null;
  if (!tables.has(items)) tables.set(items, tableOf(items));
  return tables.get(items);
}

const NONE = Object.freeze([]);

/** Every ticket; the whole list with no table. */
export const ticketsIn = (items) => indexOf(items)?.tickets ?? items;

/** Every ticket marked live; the whole list with no table. */
export const liveIn = (items) => indexOf(items)?.live ?? items;

/** Every item naming `ticketId`; the whole list with no table. */
export const namingIn = (items, ticketId) => {
  const table = indexOf(items);
  return table ? table.byTicket.get(ticketId) ?? NONE : items;
};

/** The first item with this id. */
export const itemNamed = (items, id) => {
  const table = indexOf(items);
  return table ? table.byId.get(id) : items.find((each) => each?.id === id);
};

/** The first item with this id and `kind`; searched for only with no table, or behind a repeated id. */
export const itemOfKind = (items, id, kind) => {
  const table = indexOf(items);
  if (!table || table.repeated.has(id)) return items.find((each) => each?.id === id && each.kind === kind);
  const item = table.byId.get(id);
  return item?.kind === kind ? item : undefined;
};

/** The first ticket with this id, which another kind of item may hold first. */
export const ticketNamed = (items, id) => {
  const first = itemNamed(items, id);
  return first === undefined || first.kind === KIND_TICKET ? first : ticketsIn(items).find((each) => each?.kind === KIND_TICKET && each.id === id);
};
