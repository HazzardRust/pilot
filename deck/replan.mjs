/** `deck_ticket replan`, moved out of `deck/server-tools.mjs`, which is at its line bar (private-run-files S3). */

import { EVENT } from '../hooks/lib/deck-events.js';
import { isPrivate } from '../scripts/plan-home.mjs';
import { PLAN_VERSION_FIELD } from './items-bounds.mjs';
import { KIND_TICKET } from './items.mjs';
import { SHA, SIGNED, fileAt, numberedSections, planChanges, planRefOf } from './recut.mjs';
import { DeckRefusal, listItems } from './store.mjs';
import { noteDeck } from './store-items.mjs';
import { replanTicket } from './store-tickets.mjs';

/** The sha a replan diffs from: the re-cut mark's, else the signed plan's own. */
const replanFrom = (ticket) => ticket?.recut?.from ?? ticket?.plan?.sha;

/**
 * `deck_ticket replan` (recut-decision L4, A1 overturned): a re-cut or signed yellow ticket moves its plan to `sha`
 * when §2, §5 and §8 of its architecture.md read the same there as at `replanFrom` (L5); any other edit under
 * `docs/design/<slug>/` passes and is named on the ticket line. A signed-section change, a section missing, or a sha
 * git cannot read is refused, so the plan takes a gate1. A private plan is read at `planVersion` in the run store and
 * moves to it as well (private-run-files L3). Resolves the tool's answer.
 */
export async function replanned(id, { sha, planVersion }, mover) {
  const ticket = listItems().find((item) => item.id === id && item.kind === KIND_TICKET);
  const from = replanFrom(ticket);
  if (typeof from !== 'string' || typeof ticket.repo !== 'string' || typeof ticket.plan?.artefact !== 'string') {
    throw new DeckRefusal(`${id} carries no re-cut mark or signed plan; only a re-cut or signed ticket is replanned, any other takes a gate1`);
  }
  if (typeof sha !== 'string' || !SHA.test(sha)) throw new DeckRefusal('a replan names the new plan commit as its sha');
  const gate1 = `${ticket.recut ? '' : 'deck_ticket recut, then '}post a gate1 with a \`Changed since ${from.slice(0, 7)}:\` line`;
  // Only a plan whose artefact sits at the top of its run's folder names the dir to diff; any other is never proven unchanged (L5).
  const { plan, repo } = ticket;
  const slug = /^(?:docs\/design|plans)\/([^/]+)\/[^/]+$/.exec(plan.artefact.replaceAll('\\', '/'))?.[1];
  if (slug === undefined) throw new DeckRefusal(`replan ${id}: its plan's artefact ${plan.artefact} is not in docs/design/<slug>/ or plans/<slug>/; ${gate1}`);
  const kept = isPrivate(plan.artefact);
  if (!kept && planVersion !== undefined) throw new DeckRefusal(`replan ${id}: a plan at ${plan.artefact} takes no planVersion, only its sha`);
  if (kept && !(typeof planVersion === 'string' && PLAN_VERSION_FIELD.shape.test(planVersion))) {
    throw new DeckRefusal(`replan ${id}: a private plan names its planVersion too: run pilot plan save ${slug} and give the version it prints`);
  }
  // A private plan's diff reads the run store alone, so the code's sha is looked for here.
  if (kept && await planChanges(repo, sha, sha, slug) === null) throw new DeckRefusal(`replan ${id}: ${sha} cannot be read in ${repo}`);
  const refs = await Promise.all([{ ...plan, sha: from }, { ...plan, sha, planVersion }].map((at) => planRefOf(repo, at))).catch((err) => {
    throw new DeckRefusal(`replan ${id}: ${err.message}`);
  });
  const [{ dir, sha: old, root }, { sha: next }] = refs;
  const artefact = refs[0].artefact.replaceAll('\\', '/');
  const [old7, next7] = [old, next].map((at) => at.slice(0, 7));
  const changed = await planChanges(dir, old, next, slug, root);
  if (changed === null) throw new DeckRefusal(`replan ${id}: ${old7} or ${next} cannot be read in ${dir}, so the plan is never proven unchanged; ${gate1}`);
  // A missing or twice-headed §2, §5 or §8 at either sha is never proven unchanged (L5): numberedSections maps it to null.
  const [was, now] = (await Promise.all([old, next].map((at) => fileAt(dir, at, artefact)))).map((text) => (text === null ? null : numberedSections(text)));
  if (![was, now].every((sections) => sections !== null && SIGNED.every((n) => typeof sections.get(n) === 'string'))) {
    throw new DeckRefusal(`replan ${id}: ${artefact} lacks §2, §5 or §8 at ${old7} or ${next7}, so the plan is never proven unchanged; ${gate1}`);
  }
  const moved = SIGNED.filter((n) => was.get(n) !== now.get(n)).map((n) => `§${n}`);
  if (moved.length > 0) throw new DeckRefusal(`replan ${id}: ${moved.join(', ')} changed since ${old7}; ${gate1}`);
  // The diff proved the plan unchanged since `from`; a re-cut or replan written while git ran moved it, so it proves nothing.
  const read = listItems().find((item) => item.id === id);
  if (replanFrom(read) !== from || read.plan.planVersion !== plan.planVersion) throw new DeckRefusal(`replan ${id}: it was re-cut again while its plan was read; replan it again`);
  const reworded = [...changed.filter((file) => file !== artefact), ...(changed.includes(artefact) ? rewordedSections(was, now, artefact) : [])];
  replanTicket(id, sha, planVersion);
  noteDeck(id, EVENT.replanned, `Replanned at ${sha.slice(0, 7)} by ${mover}: ${reworded.length === 0 ? 'unchanged' : `reworded ${reworded.join(', ')}`}`);
  return `Replanned ${id} at ${sha.slice(0, 7)}: signed plan kept${reworded.length === 0 ? '' : `; reworded ${reworded.join(', ')}`}.`;
}

/** Each `§<n>` whose body differs between two section maps of the artefact, or the artefact itself when no section does. */
function rewordedSections(was, now, artefact) {
  const differs = [...new Set([...was.keys(), ...now.keys()])].filter((n) => was.get(n) !== now.get(n)).map((n) => `§${n}`);
  return differs.length > 0 ? differs : [artefact];
}
