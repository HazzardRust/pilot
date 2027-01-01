/**
 * What a deck message reports (deck-message-events L1-L3): the events by name, each one's labels, and the one rule that
 * reads a stored line into them. CommonJS, so the hooks `require` what `deck/*.mjs` imports.
 *
 * `state` is the thread's state while the line is last, `says` what the hook notice and `pilot wait` call it, `next`
 * the one thing to do about it, and `wakes` whether it asks the pilot for anything.
 */

'use strict';

/** The deck's line on its own report (gate2-frees-lane spec 4), and how one stored before events is known. */
const REPORT_DUE = 'report due: add the findings with a Findings: reply';

const EVENT = Object.freeze({
  commandEnded: 'command-ended',
  commandPressed: 'command-pressed',
  crewWait: 'crew-wait',
  defaultTaken: 'default-taken',
  driftAfterLanding: 'drift-after-landing',
  driftKept: 'drift-kept',
  idle: 'idle',
  landerStopped: 'lander-stopped',
  landingProgress: 'landing-progress',
  landingShort: 'landing-short',
  laneFreed: 'lane-freed',
  limitWait: 'limit-wait',
  needsAttention: 'needs-attention',
  picturesNotAdded: 'pictures-not-added',
  planChanged: 'plan-changed',
  prNotUpdated: 'pr-not-updated',
  prOpened: 'pr-opened',
  prWaiting: 'pr-waiting',
  reminderDue: 'reminder-due',
  replanned: 'replanned',
  reportDue: 'report-due',
  resumed: 'resumed',
  screenshots: 'screenshots',
  screenshotsAsked: 'screenshots-asked',
  selfRightCase: 'self-right-case',
  serversStopped: 'servers-stopped',
  stashed: 'stashed',
  waitStopped: 'wait-stopped',
  worktreesPruned: 'worktrees-pruned',
  yielding: 'yielding',
});

const waking = (state, says, next) => Object.freeze({ state, says, next, wakes: true });
const quiet = (state, says) => Object.freeze({ state, says, next: 'Nothing is owed.', wakes: false });

const EVENTS = Object.freeze({
  [EVENT.commandEnded]: waking('command ended', 'command ended', 'Read how it ended, then close the thread.'),
  [EVENT.commandPressed]: quiet('command running', 'Run pressed'),
  [EVENT.crewWait]: waking('successor owed', 'successor owed', 'Grant the ticket with deck_ticket co-pilot and spawn its successor.'),
  [EVENT.defaultTaken]: waking('default taken', 'a question closed on its default', 'Carry on with the default.'),
  // It says nothing of a landing: the word would read as one that ended short (spec 2).
  [EVENT.driftAfterLanding]: waking('plans drifted', 'plans drifted', "Merge the pilot branch into each named ticket's feat branch, then replan it."),
  [EVENT.driftKept]: quiet('drift noted', 'drift noted, the plan kept'),
  [EVENT.idle]: waking('idle', 'idle', 'Need the ticket, or release it and spawn its successor.'),
  [EVENT.landerStopped]: waking('lander stopped', 'lander stopped', 'Find why the lander exits with no move; none restarts until the next Sign off.'),
  [EVENT.landingProgress]: quiet('landing progress', 'landing progress'),
  [EVENT.landingShort]: waking('landing ended short', 'landing ended short', 'Answer it with deck_reply on its gate2 once you have acted; a gate2 is never closed with deck_resolve.'),
  [EVENT.laneFreed]: waking('lane freed', 'lane freed', 'Start work on each ticket it names.'),
  [EVENT.limitWait]: quiet('waiting for the usage limit', 'waiting for the usage limit'),
  [EVENT.needsAttention]: waking('needs attention', 'needs attention', 'Do what the line asks, then answer it with deck_reply.'),
  [EVENT.picturesNotAdded]: waking('pictures not added', 'pictures not added', "The PR's text is written; fix the cause it names, and the next write tries again."),
  [EVENT.planChanged]: quiet('plan changed', 'the signed plan changed'),
  [EVENT.prNotUpdated]: waking('PR not updated', 'PR not updated', 'Fix the cause it names; the next write tries again.'),
  [EVENT.prOpened]: quiet('PR opened', 'PR opened'),
  [EVENT.prWaiting]: quiet('no PR yet', 'no PR yet'),
  [EVENT.reminderDue]: waking('due', 'reminder due', 'Read it with deck_read, then have it checked or skip it with a reason, as pilot-problems says.'),
  [EVENT.replanned]: quiet('replanned', 'replanned'),
  [EVENT.reportDue]: waking('awaiting findings', 'report due', 'Answer it with one deck_reply on the report that starts "Findings:"; the deck adds it to the report.'),
  [EVENT.resumed]: waking('resumed', 'resumed', 'Take the ticket up again from the head of its lane.'),
  [EVENT.screenshots]: quiet('screenshots', 'screenshots'),
  [EVENT.screenshotsAsked]: waking('screenshots asked for', 'screenshots asked for', 'Follow skills/pilot-walkthrough/pictures.md, answer with one deck_reply that starts "Screenshots:", then wait again.'),
  [EVENT.selfRightCase]: waking('self-right case', 'self-right case', 'Read it with deck_read, spawn the opportunity analyst on it, then close it with deck_resolve.'),
  [EVENT.serversStopped]: quiet('servers stopped', 'servers stopped'),
  [EVENT.stashed]: waking('paused', 'stashed', "Unless the deck is paused, give its lane the next ticket; the user's answer resumes this one."),
  [EVENT.waitStopped]: waking('stalled wait stopped', 'stalled wait stopped', 'Tell its holder; if the wait is still needed, start it again with pilot wait-for.'),
  [EVENT.worktreesPruned]: quiet('worktrees pruned', 'worktrees pruned'),
  [EVENT.yielding]: waking('paused', 'yielding', 'Send the co-pilot the pause.'),
});

/** What a line with no event reads as (L3): stored before events, or by a newer deck. */
const NOTE = { event: 'note', ...waking('deck note', 'deck note', 'Read the line; nothing is owed.') };
const PAUSED = { event: 'note', ...waking('paused', 'paused', 'Read the line for what it paused.') };

/** A deck message's event and labels (L3). `item` is the thread it is on, which an untagged line needs to be told apart. */
function readDeckLine(message, item) {
  const as = (event) => ({ event, ...EVENTS[event] });
  if (Object.hasOwn(EVENTS, message.event)) return as(message.event);
  if (message.default === true) return as(EVENT.defaultTaken);
  if (message.text === REPORT_DUE) return as(EVENT.reportDue);
  if (item?.kind === 'question') return PAUSED;
  if (item?.kind === 'gate2' && item.landing?.state === 'refused') return as(EVENT.landingShort);
  return NOTE;
}

/**
 * Whether a deck line is for the thread's owner, whoever that is (never-stuck spec 10, run-from-deck spec 4): a default
 * taken, or how a command ended. Every other deck line is the pilot's.
 */
const isForOwner = (message) => message?.from === 'deck' && (message.default === true || message.event === EVENT.commandEnded);

/** A message's words for a deck that draws the card: how a command ended, without the output under it (run-from-deck spec 16). */
const wordsOf = (message) => (message.event === EVENT.commandEnded ? message.text.split('\n\n')[0] : message.text);

/** The label a thread shows on a message: a deck message's, or null, one stored before events among them. */
const labelOf = (message) => (typeof message.event === 'string' ? readDeckLine(message).says : null);

/** A deck message that wakes nobody (ADR 0111): the deck's byline and no `seq`. */
const isQuiet = (message) => message?.author === 'deck' && !Number.isInteger(message.seq);

/** The user's Sign off, alone or with a note beside it: the press a landing answers. */
const isSignOff = (message) => /^Sign off(\n\n|$)/.test(message.text);

/**
 * Whether a read of who is waiting steps past this message (L5), as a `filter` over a thread's messages: a quiet one,
 * so it hides neither a reply nor a line still owed. A landing's progress, or a quiet line stored before events, which
 * is one, is stepped past only after the user's typed reply: after a Sign off or a short landing it is the deck acting
 * on it, so it answers. It answers any other deck line before it too, a `lane-freed` at the press among them.
 */
function isReadPast(message, index, messages) {
  if (message?.from === 'deck' && (message.to ?? 'pilot') !== 'pilot') return true; // another agent's to take, so it holds nobody else
  if (!isQuiet(message)) return false;
  if (Object.hasOwn(EVENTS, message.event) && message.event !== EVENT.landingProgress) return true;
  const before = messages.slice(0, index).findLast((each) => !isQuiet(each));
  // A pass carrying the user's replies stands for the newest of them, as in `lastSaid`.
  const said = messages.findLast((each) => Array.isArray(before?.carries) && before.carries.includes(each.seq)) ?? before;
  return said?.from === 'user' && !isSignOff(said);
}

module.exports = { EVENT, EVENTS, REPORT_DUE, isForOwner, isReadPast, labelOf, readDeckLine, wordsOf };
