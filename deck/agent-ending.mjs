/**
 * How an agent the deck started ended (usage-limit-wait L1, L3, L4): each one's output goes to a file of its own,
 * `<store>/endings/<uuid>.log`, which outlives the deck, and its last JSON result says whether the account's usage limit
 * refused it. One that was refused starts a wait for the whole deck, `deck.usageLimit: { at, words }`, dated by the
 * file's own time, so reading it again, or after a restart, never makes the wait longer.
 */

import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { findCredential, tailOf } from './credential.mjs';
import { oneLine } from './one-line.mjs';
import { readDeck, writeDeck } from './store-core.mjs';
import { storeDir } from './store-dir.mjs';
import { deckSnapshot } from './store-snapshot.mjs';

/** How long the deck starts no agent after a refusal. */
const WAIT_MS = 15 * 60_000;
/** How long past the wait the deck stays up, so the next try comes before it closes. */
const GRACE_MS = 2 * 60_000;
/** How long an ending is kept after its last write. */
const KEEP_MS = 7 * 24 * 3_600_000;
/** How much of an ending's end is read. */
const TAIL_BYTES = 64 * 1024;

const ENDING_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

const endingsDir = () => path.join(storeDir(), 'endings');
const fileOf = (id) => path.join(endingsDir(), `${id}.log`);

/** A new file for one agent's output, open for writing; null when it could not be opened, which is logged. */
export function openEnding() {
  const id = randomUUID();
  try {
    fs.mkdirSync(endingsDir(), { recursive: true, mode: 0o700 });
    return { id, fd: fs.openSync(fileOf(id), 'wx', 0o600) };
  } catch (err) {
    console.error("[deck] a file for an agent's output could not be opened, so how it ends will not be known:", err.message);
    return null;
  }
}

/** The end of `id`'s file and when it was last written, or null when it cannot be read. */
function readEnd(id) {
  let fd;
  try {
    fd = fs.openSync(fileOf(id), 'r');
    const { size, mtimeMs } = fs.fstatSync(fd);
    const held = Buffer.alloc(Math.min(size, TAIL_BYTES));
    const read = fs.readSync(fd, held, 0, held.length, size - held.length);
    return { text: held.toString('utf8', 0, read), writtenAt: Math.trunc(mtimeMs) };
  } catch (err) {
    console.error(`[deck] the agent output ${id} could not be read:`, err.message);
    return null;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

/** The last line of `text` that is a JSON result, or null. */
function resultIn(text) {
  for (const line of text.split('\n').reverse()) {
    if (!line.trimStart().startsWith('{')) continue;
    try {
      const said = JSON.parse(line);
      if (said.type === 'result') return said;
    } catch {
      // Cut short, or not JSON: an earlier line may be whole.
    }
  }
  return null;
}

const ESCAPED = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' };
/** `text` with its JSON escapes undone: in a result cut short they stand against a secret and hide where it starts. */
const unescaped = (text) => text.replace(/\\(?:u([0-9a-f]{4})|(.))/gi, (_, hex, char) => (hex ? String.fromCharCode(parseInt(hex, 16)) : ESCAPED[char] ?? char));

/** What an agent that left no result printed, for `tailOf`: as it stands, or unescaped when only that shows a credential. */
function rawWords(text) {
  const plain = unescaped(text);
  return findCredential(plain) ? plain : text;
}

/** Only these fields mean the usage limit; anything else is an ordinary failure, so no broken agent is waited on for ever. */
const isRefusal = (said) => said?.is_error === true && said.api_error_status === 429 && said.api_error === 'usage_limit_reached';

/** `deck`'s stored refusal, its time in ms, or null for none or a malformed one. */
function refusalOf(deck) {
  const { at, words } = deck?.usageLimit ?? {};
  const time = Date.parse(at);
  return Number.isFinite(time) && typeof words === 'string' ? { at: time, words } : null;
}

/**
 * How the agent whose output `id` names ended: `limited` when the usage limit refused it, which also starts the deck's
 * wait, and its last `words`, one line of at most 300 characters, null when it left none or no file. A wait that cannot
 * be stored throws: the caller would otherwise start again at once.
 */
export function endingOf(id) {
  const end = ENDING_ID.test(String(id)) ? readEnd(id) : null;
  if (end === null) return { limited: false, words: null };
  const said = resultIn(end.text);
  const words = oneLine(tailOf(typeof said?.result === 'string' && said.result.trim() !== '' ? said.result.trim() : rawWords(end.text.trim()))).toWellFormed() || null;
  const limited = isRefusal(said);
  if (limited) {
    const deck = readDeck();
    const stored = refusalOf(deck)?.at ?? -Infinity;
    // One dated far ahead, by a clock set back since, holds nothing, so it must not keep this one out.
    if (end.writtenAt > stored || stored > Date.now() + WAIT_MS) {
      deck.usageLimit = { at: new Date(end.writtenAt).toISOString(), words: words ?? '' };
      writeDeck(deck);
    }
  }
  return { limited, words };
}

/** What the agent whose output `id` names answered, whole; '' when it left no result. */
export function answerOf(id) {
  const end = ENDING_ID.test(String(id)) ? readEnd(id) : null;
  const said = end && resultIn(end.text);
  return typeof said?.result === 'string' ? said.result : '';
}

/** The stored refusal while `now` is less than `most` past it. One dated ahead, by a clock set back since, holds no longer. */
function within(now, most) {
  const refusal = refusalOf(deckSnapshot());
  return refusal !== null && Math.abs(now - refusal.at) < most ? refusal : null;
}

/** The wait the deck's agents are in: when they are tried again and what Claude said; null for none. */
export function limitHold(now = Date.now()) {
  const refusal = within(now, WAIT_MS);
  return refusal && { retryAt: refusal.at + WAIT_MS, words: refusal.words };
}

/** Whether the deck must stay up for the next try. Never throws: its caller is the idle rule's timer, where a throw would end the deck. */
export function limitWaiting(now = Date.now()) {
  try {
    return within(now, WAIT_MS + GRACE_MS) !== null;
  } catch (err) {
    console.error('[deck] the usage limit wait could not be read:', err.message);
    return false;
  }
}

/** Delete each ending last written more than 7 days before `now`. */
export function dropOldEndings(now) {
  let names;
  try {
    names = fs.readdirSync(endingsDir());
  } catch (err) {
    if (err.code !== 'ENOENT') console.error('[deck] the old agent outputs could not be listed:', err.message);
    return;
  }
  for (const name of names) {
    const file = path.join(endingsDir(), name);
    try {
      if (now - fs.statSync(file).mtimeMs > KEEP_MS) fs.rmSync(file);
    } catch (err) {
      console.error(`[deck] the old agent output ${name} could not be deleted:`, err.message);
    }
  }
}
