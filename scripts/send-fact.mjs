/**
 * A command's fact, posted to the deck after the command has printed its line (run-facts S3, spec 2): a slice merged or
 * was refused, or a check went red. It never fails its command: with no deck the fact is lost and nothing is said (A2).
 */

import { bearer } from '../hooks/lib/deck-secret.js';
import { deckUrl } from '../deck/tools.mjs';

const WAIT_MS = 2000;

/** Posts `fact`, for at most two seconds; null posts nothing, and nor does a command the suite's own gate runs. */
export async function sendFact(fact, { url, env = process.env } = {}) {
  if (!fact || env.PILOT_GATE_HOME_STORE) return;
  try {
    const answer = await fetch(new URL('/api/fact', url ?? deckUrl()), {
      method: 'POST', headers: { 'content-type': 'application/json', ...bearer() }, body: JSON.stringify(fact),
      redirect: 'error', signal: AbortSignal.timeout(WAIT_MS),
    });
    await answer.body?.cancel();
  } catch { /* no deck, or one older than this: the fact is missing, and a missed merge can be typed */ }
}

/** What `integrate`'s answer for `branch` is as a fact; null when it took the base alone. A failure with a `sha` merged, and stopped after. */
export function integrationFact(cwd, branch, { ok, line, sha }) {
  if (!branch) return null;
  const named = { cwd, branch: branch.replace(/^origin\//, '') };
  return ok ? { ...named, kind: 'merged', sha } : { ...named, kind: 'refused', line, ...(sha && { sha }) };
}
