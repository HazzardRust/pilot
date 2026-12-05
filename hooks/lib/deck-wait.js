/**
 * The start wait (session-start-deck-wait, ADR NNNN): a session's start-up call to the deck, retried while the
 * deck's port refuses it.
 *
 * The deck is started by the session's MCP client, which races the SessionStart hooks; a hook that wins reaches a
 * closed port about 2 s before the deck listens. A refused connection sent nothing, so retrying it cannot do the
 * call twice. Anything else, a timeout or an HTTP status, is a deck that is there, and fails at once (L2). Only the
 * lane's first `deck_read` and the mod's `/api/started` wait (L3): never `request()` in `deck.js`, or every hook
 * would stall on a dead deck.
 */

'use strict';

/** The bound, from the first attempt: no attempt starts after it. Not configurable (A2). */
const START_WAIT_MS = 3000;

/** The interval between a refusal and the next attempt. */
const START_POLL_MS = 250;

/** A refused connection, as Node's `http` reports it (`code`) or as `fetch` wraps it (`cause.code`). */
function refused(err) {
  if (!err || typeof err !== 'object') return false;
  return err.code === 'ECONNREFUSED' || Boolean(err.cause && err.cause.code === 'ECONNREFUSED');
}

function wait(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

/**
 * `attempt()` until it settles with anything but a refusal. Resolves `{ value, waitedMs }`, `waitedMs` 0 when the
 * first attempt answered; rejects at once with a non-refusal, and with the last refusal once the bound has passed.
 */
async function whileRefused(attempt, opts) {
  const options = opts || {};
  const boundMs = options.boundMs === undefined ? START_WAIT_MS : options.boundMs;
  const pollMs = options.pollMs === undefined ? START_POLL_MS : options.pollMs;
  const clock = options.clock || function () { return performance.now(); };
  const sleep = options.sleep || wait;

  const first = clock();
  let waited = false;
  for (;;) {
    let left;
    try {
      const value = await attempt();
      return { value: value, waitedMs: waited ? Math.round(clock() - first) : 0 };
    } catch (err) {
      left = boundMs - (clock() - first);
      if (!refused(err) || left <= 0) throw err;
    }
    waited = true;
    // The last attempt starts at the bound itself, so a deck that never comes is given up on at 3 s, not before.
    await sleep(Math.min(pollMs, left));
  }
}

module.exports = { START_WAIT_MS, START_POLL_MS, refused, whileRefused };
