/**
 * The advice text `context-size-guard.js` gives at its marks, in a co-pilot's
 * `crew-handoff` and on the pilot's work lane. Moved out of the guard verbatim
 * (blocked-steps S10); the guard requires it back and re-exports
 * `WORK_CEILING` and `workAdvice`. Neither module required here requires
 * this one or the guard at load, so there is no cycle.
 */

'use strict';

const deck = require('./deck.js');
const { tokens } = require('./guard-status.js');

/** How much of the window is gone, said the one way every message says it now (2026-09-28). */
function howFull(seen) {
  return tokens(seen.used) + ' tokens';
}

/** What the hard text will ask for, named at the advisory so it can be prepared for. */
function whatComesNext(isPilot, onDeck) {
  if (!onDeck) return 'wrap up and hand over what you are doing';
  return isPilot ? 'bring the status table current and run `pilot handoff`' : 'stash and hand off';
}

/**
 * Between tickets the hand-off costs the least it ever will, so the pilot on the
 * deck is told at the advisory not to spend the tokens before the hard mark
 * waiting for it. Only the pilot: a `handoff` item is the pilot's kind. A live
 * co-pilot survives the clear and is sent nothing (handoff-no-wait L2).
 */
function handoffNowIfIdle(isPilot, onDeck) {
  if (!isPilot || !onDeck) return '';
  return ' If nothing is in flight — no live agent, no open run — the cheapest move is the ' +
    'handoff now: one `deck_status` call, then run `pilot handoff`.';
}

/**
 * This directory's co-pilot's ticket, from `GET /api/record?repo=` (F14): a read that
 * marks nothing delivered. Null on any failure. The ticket is
 * the deck's own id, written by `deck_ticket co-pilot`.
 */
async function coPilotTicketOf(repo) {
  let found;
  try {
    found = await deck.record(repo);
  } catch (err) {
    return null;
  }
  const { coPilot: coPilotKey } = deck.STORED;
  const coPilot = found && found[coPilotKey];
  return (coPilot && coPilot[deck.STORED.field]) || null;
}

/** The `crew-handoff` a pausing co-pilot's successor is briefed with (spec 4, L1). */
async function coPilotItem(seen, repo) {
  const ticket = await coPilotTicketOf(repo);
  const record = ticket
    ? '`GET /api/record?ticket=' + ticket + '&repo=' + encodeURIComponent(repo) + '`'
    : 'unknown: the deck named no co-pilot ticket for this directory';
  const item = {
    kind: 'crew-handoff',
    title: 'Handoff: pilot-co-pilot on ' + (ticket || 'ticket unknown') + ' paused itself at ' +
      tokens(seen.used) + ' tokens',
    body:
      'Ticket: ' + (ticket || 'ticket unknown') + '.\n' +
      'Reason: self-pause at the advisory (' + howFull(seen) + ').\n' +
      'Record: ' + record + '.\n' +
      "On `paused`, the main session spawns its successor with this item's id. " +
      'Handoff failed: spawn a fresh co-pilot from the plan.',
    repo: repo,
    // The co-pilot's count at the crossing, the hand-off's token figure: the deck traces it and stores it nowhere (handoff-rate L4).
    tokens: seen.used,
  };
  // The deck's own ticket id, so the successor's grant closes this item (crew-handoff-trace spec 5).
  if (ticket) item[deck.STORED.field] = ticket;
  return item;
}

/**
 * A5 (yellow-lane spec 16-19): at this many signed gates since the pilot's last
 * hand-off (each gate1 a design, each gate2 a landing), it is told to hand off
 * before the token mark. The deck counts them (`deck/work.mjs`) and serves them
 * as `work` on `GET /api/record`.
 */
const WORK_CEILING = 2;

function workAdvice(work) {
  const plural = function (n, noun) { return n + ' ' + noun + (n === 1 ? '' : 's'); };
  return plural(work.landings, 'landing') + ', ' + plural(work.designs, 'design') +
    ' since the last hand-off: hand off now if idle (pilot handoff)';
}

/**
 * What the headless lander the deck starts with `PILOT_LANDER=1` is told at its marks (standing-lander spec 4, A6,
 * L4). It has no pilot, no `main` and no run record: its hand-off is one `crew-handoff` item, posted as itself so
 * the deck's next start finds it (`deck/lander.mjs` `landerBrief` reads kind, author, repo and open, and names the
 * id). It never runs the pilot's hand-off command and never messages anyone. Fixed words: nothing from the payload.
 */
function landerAdvice(mark) {
  if (mark === 'advisory') {
    return 'You are the lander. Finish the op in hand and start no new landing. At the hard mark you will be ' +
      'asked to post one `crew-handoff` naming the gate2 in hand and end the turn, so keep its id, what is ' +
      'committed and the next op to hand. This is said once.';
  }
  return 'You are the lander, and the landing in hand stops being finishable in the context that is left. ' +
    'Hand off to a fresh lander now, in this order:\n' +
    '1. Post one `deck_post` with `kind: "crew-handoff"`, `author: "pilot:pilot-lander"`, `repo:` this ' +
    'repository, and a body of three lines in this order: ' +
    '`Gate2: <the gate2 id in hand>`, `Committed: <what is committed in its land worktree, by sha, or nothing>`, ' +
    '`Next: <the exact next op>`.\n' +
    '2. End the turn. The deck starts a fresh lander on your exit and briefs it with this item\'s id.\n' +
    'Run no hand-off command and message no one: the item is the hand-off. This is advice and never a block. ' +
    'Said once.';
}

/**
 * What a self-right's headless agent, started with `PILOT_SELF_RIGHT_AGENT=1`, is told at its marks (self-right spec 3).
 * Its hand-off is a commit: the deck starts the next agent on it within a minute of its exit, and that one reads the
 * commit subjects and the diff. Fixed words: nothing from the payload.
 */
function selfRightAdvice(mark) {
  if (mark === 'advisory') {
    return 'You are one agent of a self-right, and another carries on if you run out of context. Finish the step in ' +
      'hand and begin no new line of enquiry. At the hard mark you will be asked to save and end your turn. This is said once.';
  }
  return 'You are one agent of a self-right, and the work in hand stops being finishable in the context that is left. ' +
    'A fresh agent carries on from your commit. Do this now, and nothing after it:\n' +
    '1. Run `pilot self-right work save "<message>"`, the message one line: what is done and the exact next step. ' +
    'It takes unfinished work and red tests. If it says nothing changed, your last save stands. A reader has nothing ' +
    'to save and skips this.\n' +
    '2. End your turn. Run neither `work done`, which is for a finished fix, nor `work stop`, which ends the fix for good.\n' +
    'This is advice and never a block. Said once.';
}

module.exports = {
  coPilotItem: coPilotItem,
  coPilotTicketOf: coPilotTicketOf,
  handoffNowIfIdle: handoffNowIfIdle,
  howFull: howFull,
  landerAdvice: landerAdvice,
  selfRightAdvice: selfRightAdvice,
  whatComesNext: whatComesNext,
  WORK_CEILING: WORK_CEILING,
  workAdvice: workAdvice,
};
