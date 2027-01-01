/**
 * A Run card's press, Stop and end (run-from-deck spec 2, 4, 6, 7, 10, 12). A press writes `starting` before anything
 * starts, so a second press, in this deck or after a restart, finds it and is refused. Nothing the command printed is
 * stored before it is checked for a credential. How a run stands is the item's `ran`, apart from the `run` posted.
 */

import { lstatSync } from 'node:fs';
import { stripVTControlCharacters } from 'node:util';

import { EVENT } from '../hooks/lib/deck-events.js';
import { ensureSecret } from '../hooks/lib/deck-secret.js';
import { isWindows } from '../hooks/lib/platform.js';
import { unstrippedEnv } from '../scripts/pilot-branch.mjs';
import { localStamp } from './archive-time.mjs';
import { findCredential } from './credential.mjs';
import { DeckRefusal } from './deck-refusal.mjs';
import { isOpen } from './items.mjs';
import { MAX_RUN_OUTPUT, isFolder, isFresh, isMarked, isUnderWay, printOf, runCard } from './run-post.mjs';
import { startHost } from './run-host.mjs';
import { withRights } from './run-programs.mjs';
import { isProtected } from './run-rights.mjs';
import { sessionEnv } from './session.mjs';
import { readDeck, storeDir, writeDeck } from './store-core.mjs';
import { deckLine } from './store-stage.mjs';
import { fenced } from './ui/markdown.mjs';

/** The commands this deck started and has not seen end, by item id. In memory only: a restarted deck has none. */
const live = new Map();
export const commandsRunning = () => live.size;

const nowIso = () => new Date().toISOString();

/** `item` marked `state`, and its owner told once. A run that already ended for its owner, as an unconfirmed Stop does, is only redrawn. */
function end(deck, item, state, facts = {}) {
  const told = item.ran?.state === 'unconfirmed';
  const at = nowIso();
  item.ran = { pressedAt: at, ...item.ran, ...facts, state, endedAt: at };
  if (told) return;
  const { notes, output } = runCard(item, Date.now());
  // The first note about the run is its press; what can't be seen or typed was drawn before it.
  const ending = notes.slice(notes.findIndex((note) => note.startsWith('Run pressed')) + 1).join(' ');
  const said = output?.trim() ? `${ending}\n\n${fenced(output)}` : ending;
  item.replies = [...(item.replies ?? []), deckLine(deck, EVENT.commandEnded, said, at)];
}

/** One write to a run's item. The item can be gone only if the store was replaced under a running command. */
function change(id, announce, edit) {
  const deck = readDeck();
  const item = deck.items.find((each) => each?.id === id);
  if (!item?.ran) return console.error(`[deck] the command of ${id} has no card left to write to`);
  edit(deck, item);
  writeDeck(deck);
  announce('run');
}

/** As `change`, for the host's own calls, where no one is there to be refused: a write that fails must not take the deck down. */
function record(id, announce, edit) {
  try {
    change(id, announce, edit);
  } catch (err) {
    console.error(`[deck] how the command of ${id} stands could not be written:`, err?.message ?? err);
  }
}

const isGone = (file) => {
  try {
    return lstatSync(file).isDirectory();
  } catch {
    return true;
  }
};

/** What of a command's output a card may keep: its tail, or only the kind of credential in it (spec 6). */
function keptOf(printed) {
  // Read as printed and as a terminal shows it: a colour code inside a key hides it from one, and joining lines could from the other.
  const shown = stripVTControlCharacters(printed).replace(/\r\n?/g, '\n').replace(/[^\P{Cc}\t\n]/gu, '');
  // PowerShell wraps a long line, so the deck's own key is looked for with the line ends taken out.
  const own = ensureSecret(storeDir());
  const withheld = [printed, shown].some((text) => text.replace(/\s/g, '').includes(own)) ? "the deck's own key" : (findCredential(printed) ?? findCredential(shown));
  if (withheld) return { withheld };
  const text = shown.trimEnd(); // PowerShell ends a table with blank lines
  if (text.length <= MAX_RUN_OUTPUT) return { output: text };
  return { output: text.slice(-MAX_RUN_OUTPUT).replace(/^[\uDC00-\uDFFF]/, ''), cut: true };
}

const DECLINED = "Windows' prompt for administrator rights was declined or not answered, so nothing ran.";

/** `{ code, output }` or `{ notStarted }`, as the host says a run ended, written on its item. */
function settle(id, run, result, stopped = false) {
  run.over = true;
  live.delete(id);
  record(id, run.announce, (deck, item) => {
    const kept = result?.output === undefined ? {} : keptOf(result.output);
    if (stopped) return end(deck, item, 'stopped', kept);
    if (result.notStarted !== undefined) return end(deck, item, 'not-started', { why: result.notStarted === 'declined' ? DECLINED : result.notStarted });
    // Stop was pressed and nothing says how the command ended, so it may still be running.
    if (item.ran.stopAt !== undefined && !Number.isInteger(result.code)) return end(deck, item, 'unconfirmed', kept);
    return end(deck, item, result.code === 0 ? 'finished' : 'failed', { ...kept, ...(Number.isInteger(result.code) ? { code: result.code } : {}) });
  });
}

/**
 * Starts the command of `id` if the card pressed, whose fingerprint is `print`, is the one stored. Everything up to the
 * start is one turn of the loop, so of two presses the second finds the first's write. The program is not looked up
 * again: the stored path runs, or the card says it is gone.
 */
export function pressRun(id, print, { host = startHost, now = Date.now, announce = () => {} } = {}) {
  const deck = readDeck();
  const item = deck.items.find((each) => each?.id === id);
  if (!item?.run) throw new DeckRefusal(`no command to run on ${id}`);
  if (item.ran) throw new DeckRefusal('this command was already run; a card runs once');
  if (!isOpen(item)) throw new DeckRefusal('this thread is closed, so its command no longer runs');
  if (print !== printOf(item.run)) throw new DeckRefusal('this card is not the one you were shown; read it again before you press Run');
  if (!isFresh(item, now())) throw new DeckRefusal('this card is over 24 hours old; ask the agent for a new one');

  const { command, program, args, dir } = item.run;
  const admin = isMarked(item.run);
  if (admin && !isWindows()) throw new DeckRefusal('a command with administrator rights is only run from here on Windows; copy it');
  const why = !isFolder(dir)
    ? 'its folder is gone.'
    : isGone(program)
      ? 'its program is no longer there.'
      : admin && !isProtected(program)
        ? 'your account can change its program now, so it gets no administrator rights.'
        : undefined;
  if (why !== undefined) {
    end(deck, item, 'not-started', { why });
    writeDeck(deck);
    announce('run');
    return item;
  }
  const at = nowIso();
  item.ran = { state: 'starting', pressedAt: at };
  item.replies = [...(item.replies ?? []), deckLine(deck, EVENT.commandPressed, `You pressed Run ${localStamp(at)}.`, at)];
  writeDeck(deck);
  announce('run');

  const run = { announce, over: false };
  live.set(id, run);
  const on = {
    ready: () => {
      if (run.over) return;
      record(id, announce, (_, each) => Object.assign(each.ran, { state: 'running', startedAt: nowIso() }));
    },
    // While Stop is waiting to be confirmed, it says how the run ended.
    ended: (result) => (run.halting ? (run.result = result) : settle(id, run, result)),
  };
  try {
    run.host = host({ program, args, text: admin ? withRights(program, command) : command, dir, env: sessionEnv(unstrippedEnv(process.env)), ...(admin && { admin }) }, on);
  } catch (err) {
    settle(id, run, { notStarted: `${err?.message ?? err}` });
  }
  return item;
}

/**
 * Ends the command of `id` and every program it started. Refused at once when none runs; the promise is kept when the
 * card says how it went, `stopped` only once the host confirms that nothing is left.
 */
export function stopRun(id) {
  const run = live.get(id);
  if (!run?.host) throw new DeckRefusal('no command is running on this card');
  run.stopping ??= stopping(id, run);
  return run.stopping;
}

async function stopping(id, run) {
  run.halting = true;
  record(id, run.announce, (_, item) => (item.ran.stopAt = nowIso()));
  let confirmed = false;
  try {
    ({ confirmed } = await run.host.stop());
  } catch (err) {
    console.error(`[deck] the command of ${id} could not be stopped:`, err?.message ?? err);
  }
  run.halting = false; // an end heard from here on is written as it comes
  // A real exit code means the command ended by itself just as Stop was pressed.
  if (confirmed && !Number.isInteger(run.result?.code)) settle(id, run, run.result, true);
  else if (run.result) settle(id, run, run.result);
  else {
    live.delete(id); // its pipe is closed, so keeping the deck up would not keep the command
    record(id, run.announce, (deck, item) => end(deck, item, 'unconfirmed'));
  }
  return { confirmed };
}

/** Marks every run this deck did not start as unknown, at its start (spec 10): the deck that started it is gone, and it never runs again. */
export function loseRuns() {
  const deck = readDeck();
  const lost = deck.items.filter((item) => isUnderWay(item) && !live.has(item.id));
  if (lost.length === 0) return [];
  for (const item of lost) end(deck, item, 'unknown');
  writeDeck(deck);
  return lost.map((item) => item.id);
}
