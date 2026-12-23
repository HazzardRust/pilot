/**
 * The self-righter (self-right spec 1; L4, L9): the deck's 60 s tick over the rights, which finds each one's next move.
 * Here that is one: a right being fixed gets its agent.
 */

import { ensureRightAgent } from './right-agents.mjs';
import { rightsOf } from './rights.mjs';

/** The log each scratch deck's `off` line went to, so a tick a minute says it once. */
const toldOff = new WeakSet();
const toLog = (line) => console.error(line);

/**
 * One pass over every right. Never throws. On a scratch deck (`scratch`) it does nothing without `PILOT_SELF_RIGHT=1`:
 * a copied store can name the user's real repositories (E14). `deps` also carries `ensureRightAgent`'s seams.
 */
export function tickRights({ scratch = false, log = toLog, ...deps } = {}) {
  try {
    if (scratch && (deps.env ?? process.env).PILOT_SELF_RIGHT !== '1') {
      if (!toldOff.has(log)) log('[deck] self-right is off on a scratch deck');
      toldOff.add(log);
      return;
    }
    for (const right of rightsOf()) {
      if (right.state !== 'fixing') continue;
      try {
        const { started, why } = ensureRightAgent(right, 'fix', deps);
        if (!started && why !== 'started this round') log(`[deck] no agent started for self-right ${right.id}: ${why}`);
      } catch (err) {
        log(`[deck] no agent started for self-right ${right.id}: ${err.message}`);
      }
    }
  } catch (err) {
    log(`[deck] the self-rights could not be read: ${err.message}`);
  }
}
