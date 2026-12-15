/**
 * The one `posted` trace write for a hand-off (handoff-rate S3, spec 3, 7; L4): `deck_post` and the chain both
 * call it, so a chained hand-off leaves its row too. The token figure is the deck's choice, never an agent's:
 * a pilot `handoff` takes the status line's count for its directory when that count is fresh (A9); a
 * `crew-handoff` takes the figure the guard sent over the bearer-authenticated `/api/tool`, since the guard
 * holds the co-pilot's count and the directory's entry is the main session's. `step` keeps only a bounded
 * integer, so anything else sent is dropped there.
 */

import { createRequire } from 'node:module';

import { KIND_CREW_HANDOFF, KIND_HANDOFF } from './items.mjs';
import { runOwners } from './usage.mjs';
import { step } from '../hooks/lib/wrapper-log.js';

// The guard owns the count's lookup, as it owns the mark (handoff-over-mark L3): asked, never copied into deck/.
const { countAt } = createRequire(import.meta.url)('../hooks/context-size-guard.js');

/** How old a status-line count may be and still be a hand-off's figure (A9). */
const FRESH_MS = 10 * 60 * 1000;

/** The directory's count when it was taken within FRESH_MS of `now`, else undefined. */
function freshCount(repo, now) {
  const who = runOwners(repo);
  const count = who && countAt(repo, undefined, who.owners, who.owned);
  const at = Date.parse(count?.at);
  return count && Number.isFinite(at) && Math.abs(now - at) <= FRESH_MS ? count.used : undefined;
}

/** Write the hand-off's `posted` row: ids and kinds only (crew-handoff-trace spec 7), and its token figure. */
export function postedStep(item, given = {}, now = Date.now()) {
  if (item.kind !== KIND_HANDOFF && item.kind !== KIND_CREW_HANDOFF) return;
  const tokens = item.kind === KIND_HANDOFF ? freshCount(item.repo, now) : given.tokens;
  step({ step: 'posted', kind: item.kind, item: item.id, ticket: item.ticket, tokens });
}
