/**
 * The deck's word on a signed private plan that changed after its Sign off (private-run-files spec 4; L7, A3): looked
 * for at a co-pilot's grant, at each status update and at the gate2, and said on the ticket. The build goes on.
 */

import { EVENT } from '../hooks/lib/deck-events.js';
import { isPrivate } from '../scripts/plan-home.mjs';
import { held } from './hold-log.mjs';
import { KIND_TICKET, isOpen } from './items.mjs';
import { planEdits } from './recut.mjs';
import { deckSnapshot } from './store-snapshot.mjs';
import { noteDeck } from './store-items.mjs';

/** The open ticket `id` while a signed private plan stands on it; a re-cut's plan is being changed on purpose. */
function signedTicket({ items }, id) {
  const ticket = items.find((item) => item.id === id);
  const stands = ticket?.kind === KIND_TICKET && isOpen(ticket) && !ticket.recut && typeof ticket.repo === 'string';
  return stands && isPrivate(ticket.plan?.artefact) ? ticket : undefined;
}

/**
 * Checks ticket `id`'s signed plan and says a change on its thread, once until it differs (E8): the same line after a
 * replan or a new Sign off is a new change. `deck` is the store a caller just wrote, so a post that owes no check reads it
 * no second time; `announce` repaints the pages. Resolves when done; never rejects, since
 * nobody awaits it.
 */
export async function notePlanEdits(id, { deck, announce = () => {} } = {}) {
  try {
    const checked = signedTicket(deck ?? deckSnapshot(), id);
    if (checked === undefined) return;
    const found = await planEdits(checked.repo, checked.plan);
    if (found.state === 'same') return;
    // Read again after the await: a replan, a re-cut or another check in the meantime has its own say.
    const now = deckSnapshot();
    const ticket = signedTicket(now, id);
    if (ticket?.plan.planVersion !== checked.plan.planVersion) return;
    const line = found.state === 'changed' ? `Plan changed since Sign off: ${found.parts.join(', ')}` : `Signed plan cannot be read: ${found.dir}`;
    const signedAt = now.items.find((item) => item.id === ticket.plan.gate1)?.resolvedAt ?? '';
    const last = ticket.replies?.findLast((reply) => [EVENT.planChanged, EVENT.replanned].includes(reply.event) && String(reply.repliedAt) > signedAt);
    if (last?.text === line) return;
    held('plan-check', () => noteDeck(id, EVENT.planChanged, line));
    announce('plan-changed');
  } catch (err) {
    console.error(`[deck] the signed plan of ${id} was not checked:`, err?.message ?? err);
  }
}
