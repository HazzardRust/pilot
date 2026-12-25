/**
 * What a read makes of a thread an older deck stored, without a version bump: `store-core.mjs` applies it to each
 * parse, and to the threads a save changed, so the tree held after a save is the one a read would give.
 * Every read of the store loads this module, so it imports nothing that loads the store or runs git.
 */

import { KIND_CHAT, KIND_TICKET, KIND_USER } from './items.mjs';

/**
 * The main slot is never yellow (ADR 0087): a write that turns a ticket yellow drops its `live`, and a
 * ticket stored before that, yellow and live, reads not live; the next write stores it so. A ticket a
 * 0.7.19 sub-deck held (`holder`, yellow-agent S10) was in that sub-deck's slot, never the main one:
 * it reads without either, queued in its state. A ticket with neither matches nothing: idempotent.
 */
function notLiveYellow(item) {
  if (item?.kind !== KIND_TICKET || !('holder' in item || (item.state === 'yellow' && item.live === true))) return item;
  const { live, holder, ...rest } = item;
  return rest;
}

/**
 * A thread Create made before 2026-09-28 was stored as a chat with `created: true`;
 * it reads as a user thread, and the next write stores it so. Nothing else about it
 * changes, replies included, and a user thread carries no `created`, so a second
 * read matches nothing: the migration is idempotent and needs no version bump.
 */
function asUserThread(item) {
  if (item?.kind !== KIND_CHAT || item.created !== true) return item;
  const { created, ...rest } = item;
  return { ...rest, kind: KIND_USER };
}

/**
 * A ticket posted before slice-estimates carried `estimate`, in minutes, and a signed one carried
 * one in its plan too; it reads without either, and the next write stores it so (L11). Nothing is
 * converted: the ticket shows no size until a slice count is given. A ticket without them matches
 * nothing, so the migration is idempotent.
 */
function withoutEstimate(item) {
  if (item?.kind !== KIND_TICKET) return item;
  const planned = item.plan !== null && typeof item.plan === 'object' && 'estimate' in item.plan;
  if (!('estimate' in item) && !planned) return item;
  const { estimate, ...rest } = item;
  if (planned) {
    const { estimate: _, ...plan } = item.plan;
    rest.plan = plan;
  }
  return rest;
}

/** Whether `ticket` holds a signed plan no co-pilot was ever granted on (L4), the one whose first grant checks drift. */
export const neverGranted = (ticket) => ticket?.plan !== null && typeof ticket?.plan === 'object' && ticket.plan.grantedAt === undefined;

/**
 * A deck from before `plan.grantedAt` existed (QA-F1) cannot say which plans a co-pilot was granted on, so on a store
 * without `grantsStamped` each unstamped ticket plan reads granted, `'legacy'`, and is never re-cut part-built (L4).
 * In place, at read; the store's next write keeps the stamps and the mark, so a plan signed after reads unstamped.
 */
function stampLegacyGrants(deck) {
  if (deck.grantsStamped === true) return;
  for (const item of deck.items) if (item?.kind === 'ticket' && neverGranted(item)) item.plan.grantedAt = 'legacy';
  deck.grantsStamped = true;
}

/** What a read makes of each entry, in place: the next write keeps it (never-stuck QA-F1). */
export function readAs(deck) {
  stampLegacyGrants(deck);
  deck.items = deck.items.map((item) => notLiveYellow(withoutEstimate(asUserThread(item))));
  return deck;
}
