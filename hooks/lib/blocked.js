#!/usr/bin/env node
/**
 * The one place a blocked step becomes a deck item (gate-no-stall L2, L4).
 *
 * A blocked step is a call that was not run because auto mode denied it, or a hook refused
 * its prompt. Both reach the user the same way: as one question on the deck naming the
 * command, the reason and the agent, `blocking` on the ticket the deck files that agent's lane
 * under (`filedTicket`), so the gate2 it holds up waits for it.
 * `permission-denied.js` is the first caller; `permission-refuse.js` is the second (S2).
 *
 * Fails open like every deck hook: no live run in `repo`, a deck that does not answer, or a
 * post the deck refuses all come back as null with nothing thrown. A repeat of the same
 * command in the same session is claimed by a file (L3), so it posts once a window; a post
 * that failed gives its claim back, so the next denial of that command may still post. A
 * claim older than the window is free, whether its post landed or its hook was killed
 * mid-post, so a repeat after it posts again rather than being held for good.
 *
 * The command also reaches the classifier log (`deck/classifier-log.mjs`, crew-refusals S4),
 * which runs the deck's credential check, `findCredential`, before it writes; `deps.onTicket`
 * is handed the ticket resolved here, so the log entry names it.
 */

'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const client = require('./deck.js');
// Loaded at the call: at the top it is an ESM require cycle on Node 22.13. A load that fails throws: nothing posts.
const findCredential = (text) => require('../../deck/credential.mjs').findCredential(text);

const TITLE_MOST = 80;
const FIELD_MOST = 600; // a description or a reason
const FOLDER_MOST = 260;
const PROSE_MOST = 1200; // the deck's `MAX_QUESTION_CHARS`, which leaves the fenced command out
const KEPT_BYTES = 64 * 1024; // the deck's `MAX_TEXT_BYTES`
const SHELL_NAMES = { bash: 'Git Bash', powershell: 'PowerShell' };
const RAN = 'I ran it';
const SKIP = 'Skip it';
const WINDOW_MS = 10 * 60 * 1000; // how long one claim holds its step

/** Why the step was not run, by its `source`: the caller says which, so the item never guesses. */
const DENIED = 'Auto mode denied this call, so it was not run';
const LEAD = {
  denied: DENIED,
  refused: "Its permission prompt was refused by the pilot's hook, so this call was not run",
  'no-verdict': DENIED, // a no-verdict that comes back is posted as the denial it is (blocked-steps L2)
};

/** The claim file for one step: a hash of session and key, so neither reaches a file name. */
function claimPath(dir, session, key, ext) {
  const hash = crypto.createHash('sha256').update(String(session) + '\0' + key).digest('hex').slice(0, 32);
  return path.join(dir, hash + (ext || '.claim'));
}

/**
 * Make the marker file: true when newly made, false when it exists and is within the window, null
 * when the directory is unusable (a file in its place) or the open fails for another reason. An
 * expired marker is unlinked and made afresh, once, never written through a planted link.
 */
function take(file, now) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
  } catch (_err) {
    return null;
  }
  try {
    fs.closeSync(fs.openSync(file, 'wx'));
    return true;
  } catch (err) {
    if (err.code !== 'EEXIST') return null;
    if (!isExpired(file, now)) return false;
    release(file);
    return take(file, function () { return -Infinity; }); // once: a fresh marker never expires
  }
}

/**
 * True the first time a no-verdict of this call is seen in a window (blocked-steps L1): its marker
 * is written and nothing is posted, since the reissue usually runs. An unwritable dir errs towards
 * posting, as a claim does.
 */
function firstSight(file, now) {
  return take(file, now) === true;
}

/** True when this step is newly claimed; false when it already was. An unwritable dir errs towards posting. */
function claim(file, now) {
  return take(file, now) !== false;
}

/** Whether a claim is older than one window. */
function isExpired(file, now) {
  try {
    return now() - fs.statSync(file).mtimeMs > WINDOW_MS;
  } catch (_err) {
    return false;
  }
}

function release(file) {
  try {
    fs.unlinkSync(file);
  } catch (_err) {
    // Already gone, or never written: either way nothing holds the step.
  }
}

/** The sources auto mode stopped, the only ones the bypass hint is shown on (bypass-discoverable L2). */
const AUTO_MODE = ['denied', 'no-verdict'];

/**
 * The bypass hint for an auto-mode step, or null: never for a refused prompt, and null on any failure (L4).
 * `deps.home` is the home `bypassHint` and `recordHint` read.
 */
async function hintFor(step, deps) {
  if (!AUTO_MODE.includes(step.source)) return null;
  try {
    const line = (await import('../../scripts/bypass.mjs')).bypassHint(step.repo, 'blocked', { home: deps && deps.home });
    return typeof line === 'string' && line !== '' ? line : null;
  } catch (_err) {
    return null;
  }
}

/** Mark the repository told at `blocked` once its hint has landed; never throws (L3, L4). */
async function recordTold(step, deps) {
  try {
    (await import('../../scripts/bypass.mjs')).recordHint(step.repo, 'blocked', { home: deps && deps.home });
  } catch (_err) {
    // An unwritten mark tells the repository once more, nothing worse.
  }
}

/** `command` in a fence longer than any run of backticks it holds, so nothing in it closes the fence. */
function fenced(command, shell) {
  const longest = (command.match(/`+/g) || []).reduce(function (most, run) { return Math.max(most, run.length); }, 0);
  const fence = '`'.repeat(Math.max(3, longest + 1));
  return fence + shell + '\n' + command + '\n' + fence;
}

/**
 * `text` on one line of at most `most` characters: the agent writes these fields, and a line of their own could
 * open a fence or a `Command:` line and change how the body reads back (`deck/blocked-shape.mjs`).
 */
function oneLine(text, most) {
  const line = String(text).replace(/\s+/g, ' ').trim();
  return line.length > most ? line.slice(0, Math.max(0, most - 1)) + '…' : line;
}

const GIT = 'git(?:\\.exe)?(?:\\s{1,20}-(?:[Cc]\\s{1,20}(?:"[^"\\n]{0,300}"|\'[^\'\\n]{0,300}\'|\\S+)|\\S+)){0,5}\\s{1,20}';
const DELETES = new RegExp(
  '(?<![\\w.-])(?:' +
    '(?:rm|rmdir|rd|del|erase|Remove-Item|ri|unlink)(?:\\.exe)?(?![\\w.=:/-])' +
    '|' + GIT + '(?:clean(?![\\w-])|reset\\s[^\\n;|&]{0,200}?--hard|branch(?:\\s[^\\n;|&]{0,200}?)?\\s-[a-z]{0,5}D(?![\\w-])|worktree\\s{1,20}remove(?![\\w-]))' +
    '|drop\\s{1,20}table\\b|delete\\s{1,20}from\\b|truncate\\b' +
  ')|(?<!\\S)--?delete(?![\\w])[\\w-]*',
  'i',
);

/** The first delete command it recognises in `command`, as written, or null. Not a guarantee, and the box says so. */
function deletesIn(command) {
  const found = DELETES.exec(command);
  return found ? found[0] : null;
}

/** The lines naming what was blocked: a shell's command whole in its fence, with where it runs and what it does. */
function commandLines(step, description) {
  if (!SHELL_NAMES[step.shell]) return ['Command: ' + step.command];
  const deletes = deletesIn(step.command);
  return [
    '**Runs in:** ' + SHELL_NAMES[step.shell] + (step.cwd ? ', in `' + oneLine(step.cwd, FOLDER_MOST) + '`' : ''),
    "**What it does, in the agent's words:** " + (description || 'The agent gave no description'),
    '**Deletes:** ' + (deletes ? 'yes, it contains `' + oneLine(deletes, 80) + '`' : 'none recognised; this is not a guarantee'),
    fenced(step.command, step.shell),
  ];
}

/** The item's body; the description and the reason share what the deck's length leaves them, the command uncounted. */
function bodyFor(step, hint) {
  const build = function (description, reason) {
    return [
      LEAD[step.source] + '; it is not retried and not routed around.',
      ...commandLines(step, description),
      'Reason: ' + reason,
      'Agent: ' + step.agent,
      'Run it yourself and press ' + RAN + '.',
      ...(hint ? [hint] : []),
    ].join('\n\n');
  };
  const command = SHELL_NAMES[step.shell] ? step.command.length : 0;
  const room = PROSE_MOST - (build('', '').length - command);
  const description = oneLine(step.description || '', Math.min(FIELD_MOST, Math.floor(room / 2)));
  return build(description, oneLine(step.reason || 'none given', Math.min(FIELD_MOST, room - description.length)));
}

/** The body when the deck cannot keep the command: never a cut or masked one, which would fail when run (A10). */
function withheldBody(step, why, ask, hint) {
  const reason = oneLine(step.reason || 'none given', FIELD_MOST / 2);
  return [
    LEAD[step.source] + '; it is not retried and not routed around.',
    '**The command is not shown:** ' + why,
    'Reason: ' + (findCredential(String(step.reason) + '\n' + reason) ? 'not shown, it holds a credential' : reason),
    'Agent: ' + step.agent,
    ask + ', then press ' + RAN + '.',
    ...(hint ? [hint] : []),
  ].join('\n\n');
}

function itemFor(step, ticket, hint) {
  let title = 'Blocked: ' + step.command.slice(0, TITLE_MOST);
  let body = bodyFor(step, hint);
  // The fields as given and as posted: a clip must not hide half a credential, nor a joined line make one the deck refuses.
  const said = [step.command, step.description, step.reason, step.cwd, title, body].filter(Boolean).join('\n');
  const why = findCredential(said)
    ? ['the call holds what looks like a credential, so the deck does not keep it.', 'Ask the agent how to run it']
    : Buffer.byteLength(body, 'utf8') > KEPT_BYTES
      ? ['it is ' + step.command.length + ' characters long, too long for the deck to keep.', 'Ask the agent for it']
      : null;
  if (why) {
    title = 'Blocked: a command was withheld';
    body = withheldBody(step, why[0], why[1], hint);
  }
  const item = { kind: 'question', title: title, body: body, options: [RAN, SKIP], recommended: SKIP, repo: step.repo };
  if (ticket) {
    item[client.STORED.field] = ticket.id;
    item.blocking = true;
  }
  return item;
}

/** The item id in the deck's prose answer to a post ("Posted itm_x to the deck. ..."), or null. */
function postedId(answer) {
  const text = answer && answer.content && answer.content[0] && answer.content[0].text;
  const found = typeof text === 'string' ? /\bitm_\w+/.exec(text) : null;
  return found ? found[0] : null;
}

/**
 * Post one blocked step: the item id, or null when nothing was posted. `step.source` is
 * `denied` (auto mode denied the call), `refused` (a hook refused its prompt) or `no-verdict`
 * (auto mode's classifier gave no verdict): a no-verdict posts only on its second sight within
 * the window. `step.key`, when given, is what the step is claimed by in place of its command.
 * `deps.deck` is the deck client (`./deck.js` by default), `deps.claims` the claim directory,
 * `deps.now` the clock a claim is aged by, `deps.live` true when the caller already found a
 * live run in `step.repo`, so the deck is not asked twice; `deps.onTicket`, when given, is
 * called with the ticket the step is filed under (null when none) before the post. A `denied` or
 * `no-verdict` item ends with the bypass hint while its repository is untold (bypass-discoverable L2),
 * marked told only once the post lands; `deps.home` is the home the hint reads.
 */
async function postBlocked(step, deps) {
  const deck = (deps && deps.deck) || client;
  const claims = (deps && deps.claims) || path.join(os.tmpdir(), 'pilot-blocked');
  const now = (deps && deps.now) || Date.now;
  if (!step || typeof step.repo !== 'string' || typeof step.session !== 'string' || step.session === '') return null;
  if (typeof step.command !== 'string' || step.command === '') return null;
  const key = typeof step.key === 'string' && step.key !== '' ? step.key : step.command;
  if (step.source === 'no-verdict' && firstSight(claimPath(claims, step.session, key, '.seen'), now)) return null;

  if (!(deps && deps.live)) {
    try {
      if (!client.isOnDeck(await deck.runs(), step.repo)) return null;
    } catch (_err) {
      return null; // no deck: nothing to post to
    }
  }

  const file = claimPath(claims, step.session, key);
  if (!claim(file, now)) return null;
  try {
    // The deck names the denied lane's ticket by agent type (blocked-yellow-yields spec 7); none, or no answer,
    // and the run is still live: a plain question still reaches the user.
    const ticket = await Promise.resolve()
      .then(function () { return deck.filedTicket(step.repo, String(step.agent)); })
      .catch(function () { return null; });
    if (deps && typeof deps.onTicket === 'function') deps.onTicket(ticket);
    const hint = await hintFor(step, deps);
    const id = postedId(await deck.post(itemFor(step, ticket, hint)));
    if (id === null) throw new Error('the deck named no item');
    if (hint !== null) await recordTold(step, deps);
    return id;
  } catch (err) {
    process.stderr.write('pilot: blocked step not posted (' + ((err && (err.code || err.name)) || 'error') + ')\n');
    release(file); // not posted, so not claimed: the next denial of this command may post
    return null;
  }
}

module.exports = { postBlocked: postBlocked, itemFor: itemFor, deletesIn: deletesIn };
