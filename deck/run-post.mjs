/**
 * What an agent's Run card holds and what a deck draws of it (run-from-deck spec 1, 6, 8, 12, 15): the checks at post,
 * the fingerprint a press must match, and the card both decks draw. It starts nothing; `run-command.mjs` does. It
 * imports no store module, so `store-items.mjs` can call it.
 */

import { createHash } from 'node:crypto';
import { realpathSync, statSync } from 'node:fs';
import path from 'node:path';

import { isWindows } from '../hooks/lib/platform.js';
import { localStamp } from './archive-time.mjs';
import { isBlockedTitle } from './blocked-shape.mjs';
import { findCredential } from './credential.mjs';
import { DeckRefusal } from './deck-refusal.mjs';
import { KIND_QUESTION, authorKind, isOpen } from './items.mjs';
import { programFor } from './run-programs.mjs';
import { isProtected, windowsAsks } from './run-rights.mjs';
import { copyable } from './ui/markdown.mjs';

/** How long a card offers Run (L6). */
export const RUN_MAX_AGE_MS = 24 * 60 * 60 * 1000;
/** The most of a command's output a card keeps, its last this many characters (spec 4). */
export const MAX_RUN_OUTPUT = 2_000;

const MAX_COMMAND = 4_000;
const MAX_ARGS = 1_000;
const MAX_REASON = 200;
const RUN_FIELDS = ['command', 'program', 'args', 'dir', 'admin'];
/** The deck answers or closes a thread by these, so a Run card takes none (A5). */
const NOT_BESIDE = ['recommended', 'options', 'proposal', 'blocking'];

// Wider than `copyable`, which a Copy uses: every control, format and default-ignorable character but a tab and a line end.
const UNSEEN = /[^\P{C}\p{Cn}\p{Co}\t\n]|[\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/u;
const codePoint = (char) => `U+${char.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`;

function refuseHidden(name, text) {
  const hidden = [...text].find((char) => UNSEEN.test(char) || !copyable(char));
  if (hidden !== undefined) throw new DeckRefusal(`run's ${name} holds a character the user can't see (${codePoint(hidden)}); take it out`);
}

function requireLine(name, value, most) {
  if (typeof value !== 'string' || value.trim() === '') throw new DeckRefusal(`a Run card needs ${name}`);
  if (most !== undefined && value.length > most) throw new DeckRefusal(`${name} is at most ${most} characters, not ${value.length}`);
  if (value.includes('\n')) throw new DeckRefusal(`${name} is one line`);
  return value;
}

/** Whether `dir` is a folder now. */
export const isFolder = (dir) => statSync(dir, { throwIfNoEntry: false })?.isDirectory() === true;

const NETWORK = "run's dir is a network folder, and another computer could change what the command finds there; name a folder on this one";
/** Two leading slashes, a server's share. Read before the disk is, since looking at a share signs in to its server. */
const isNetwork = (dir) => /^[\\/]{2}/.test(dir);

function requireFolder(dir) {
  requireLine("run's dir", dir);
  refuseHidden('dir', dir);
  if (isWindows() && isNetwork(dir)) throw new DeckRefusal(NETWORK);
  // `path.isAbsolute` passes `\foo` on Windows, which hangs on the deck's own drive.
  if (isWindows() ? !/^[A-Za-z]:[\\/]/.test(dir) : !path.isAbsolute(dir)) throw new DeckRefusal("run's dir is a full path");
  let real;
  try {
    real = isFolder(dir) ? realpathSync.native(dir) : undefined;
  } catch {
    real = undefined; // a folder the deck may not open is one it can't start a command in
  }
  if (real === undefined) throw new DeckRefusal("run's dir is not a folder the deck can open");
  // A mapped drive's letter resolves to its share.
  if (isWindows() && isNetwork(real)) throw new DeckRefusal(NETWORK);
}

/**
 * A post's fields with its `run` checked and its program's full path in place of the name asked for (A10), or the fields
 * as given when it has none. No refusal repeats a value: the credential check comes first, and
 * the program's own refusal, which may name it, after.
 */
export function runFields(fields, find = programFor) {
  const { kind, title, body, run } = fields;
  if (run === undefined) return fields;
  if (kind !== KIND_QUESTION) throw new DeckRefusal('only a question takes run');
  if (isBlockedTitle(title)) throw new DeckRefusal('a Blocked step takes no run: the user runs it by hand');
  const beside = NOT_BESIDE.filter((name) => fields[name] !== undefined);
  if (beside.length > 0) throw new DeckRefusal(`a Run card takes no ${beside.join(', ')}: only the user's press answers it`);
  if (run === null || typeof run !== 'object' || Array.isArray(run)) throw new DeckRefusal('run is an object of command, program, args, dir and admin');
  const unknown = Object.keys(run).filter((name) => !RUN_FIELDS.includes(name));
  if (unknown.length > 0) throw new DeckRefusal(`run takes ${RUN_FIELDS.join(', ')} and nothing else`);

  const { command, program, args = [], dir, admin } = run;
  if (admin !== undefined && admin !== true) throw new DeckRefusal("run's admin is true, or left out");
  requireLine('body', body, MAX_REASON);
  if (typeof command !== 'string' || command.trim() === '') throw new DeckRefusal("a Run card needs run's command");
  if (command.length > MAX_COMMAND) {
    throw new DeckRefusal(`run's command is at most ${MAX_COMMAND} characters, not ${command.length}; put the rest in a script file`);
  }
  requireLine("run's program", program);
  if (!Array.isArray(args) || args.some((arg) => typeof arg !== 'string')) throw new DeckRefusal("run's args is a list of strings");
  if (args.join(' ').length > MAX_ARGS) throw new DeckRefusal(`run's args are at most ${MAX_ARGS} characters together`);
  if (args.some((arg) => arg.includes('\n'))) throw new DeckRefusal("run's args are one line each");
  for (const [name, text] of [['command', command], ['program', program], ...args.map((arg) => ['args', arg])]) refuseHidden(name, text);
  for (const [name, text] of [['title', String(title)], ['body', body]]) refuseHidden(`card's ${name}`, text);
  // The arguments are read as one line too: a flag and its value are two of them.
  const credential = findCredential(`${program} ${args.join(' ')}\n${command}\n${dir}`);
  if (credential) throw new DeckRefusal(`run looks like it holds ${credential}; have the command read it from where it is kept`);
  requireFolder(dir);

  const found = find({ program, args, command });
  refuseHidden('program', found.program);
  if (!found.takesLines && command.includes('\n')) {
    throw new DeckRefusal('this program takes a command of one line and would run only the first; use powershell or git bash');
  }
  if (admin && isWindows() && !isProtected(found.program)) {
    throw new DeckRefusal("only a program in the Windows or Program Files folders, named by its own path and not a link, that the user's account can't change may have administrator rights; use powershell");
  }
  const { name } = found;
  return { ...fields, run: { command, program: found.program, args: found.args, dir, ...(admin && { admin }), ...(name === undefined ? {} : { name }) } };
}

/** Whether the agent marked the command as needing administrator rights. Only `true` counts, in the card, its fingerprint and the press alike. */
export const isMarked = (run) => run.admin === true;

/** The fingerprint of what a press starts (spec 2): every stored value that reaches the program. */
export const printOf = ({ command, program, args, dir, admin }) =>
  createHash('sha256').update(JSON.stringify([command, program, args, dir, admin === true])).digest('hex');

/** Whether the card is still young enough to run (spec 15). A date that does not read is too old. */
export const isFresh = (item, now) => now - Date.parse(item.postedAt) < RUN_MAX_AGE_MS;

/** Whether the command is starting or running: what Stop ends, and what a restart loses. */
export const isUnderWay = (item) => item?.ran?.state === 'starting' || item?.ran?.state === 'running';

/** Every character past ASCII, each once and with its code point, so a look-alike letter is told from the plain one. */
function namedCharacters({ command, program, args, dir }) {
  const past = new Set([...[command, program, ...args, dir].join('')].filter((char) => char.codePointAt(0) > 0x7e));
  if (past.size === 0) return [];
  return [`Not plain ASCII: ${[...past].map((char) => (/[\p{Z}\p{M}\p{C}]/u.test(char) ? codePoint(char) : `${char} (${codePoint(char)})`)).join(', ')}.`];
}

/** What Stop and the end of a run can't reach (spec 7, E10). */
const UNSEEN_PROGRAMS = isWindows()
  ? "The deck can't see a program Windows started for it: a service, a scheduled task or one with administrator rights."
  : "The deck can't see a program that left the command's group.";

const ENDINGS = {
  finished: 'Finished',
  failed: 'Failed',
  stopped: 'Stopped',
};

/** What a press on a marked card does on this computer (spec 13, E16). */
function rightsNote(asks) {
  if (asks === false) {
    return 'Windows may not ask you on this computer: its prompts are off, or the deck has administrator rights already. A press on Run may be all it takes, so leave it if you are not sure.';
  }
  const unsure = asks === undefined ? ' The deck could not tell whether this computer is set to ask.' : '';
  return `When you press Run, Windows asks you for those rights. Read the command here first: Windows' prompt may not show it plainly.${unsure}`;
}

/** How the run stands, in lines ready to draw. */
function progressOf(item, now, asks) {
  const { ran } = item;
  const marked = isMarked(item.run);
  if (ran === undefined) {
    if (!isOpen(item)) return ['Never run: the thread closed first.'];
    if (!isFresh(item, now)) return ['This card is over 24 hours old, so it no longer offers Run. You can still copy the command.'];
    if (marked && !isWindows()) return ['Run is not offered for administrator rights on macOS and Linux. Copy the command and run it yourself.'];
    return [
      ...(marked ? [rightsNote(asks())] : []),
      "You can't type into it while it runs. A question it asks gets an empty answer or none, and the command may carry on as if you said yes.",
      'A program it leaves running ends with it.',
    ];
  }
  const pressed = `Run pressed ${localStamp(ran.pressedAt)}.`;
  const ended = localStamp(ran.endedAt);
  switch (ran.state) {
    case 'starting':
    case 'running': {
      if (ran.stopAt !== undefined) return [pressed, `Stop pressed ${localStamp(ran.stopAt)}. Waiting for it to end.`];
      if (ran.state === 'starting' && marked && asks() !== false) return [pressed, "Waiting for your answer to Windows' prompt. If you don't see it, look on the taskbar."];
      return ran.state === 'starting' ? [pressed, 'Starting.'] : [pressed, `Running since ${localStamp(ran.startedAt)}. Its output shows when it ends.`];
    }
    case 'finished':
    case 'failed':
    case 'stopped':
      return [
        pressed,
        `${ENDINGS[ran.state]} ${ended}${ran.code === undefined ? '' : `, exit code ${ran.code}`}.`,
        ...(ran.state === 'failed' && ran.code === undefined ? ['Something outside the deck ended it, so it gave no exit code.'] : []),
        ...(ran.state === 'stopped' ? [UNSEEN_PROGRAMS] : []),
        ...outputNotes(ran),
      ];
    case 'unconfirmed':
      return [pressed, `Stop could not be confirmed ${ended}. The command may still be running: look in ${isWindows() ? 'Task Manager' : 'the process list'}.`, ...outputNotes(ran)];
    case 'not-started':
      return [pressed, `Not started: ${ran.why}`, 'Ask the agent for a new card.'];
    default:
      return [pressed, "The deck closed while it ran, so how it ended is unknown. It won't run again: check by hand, or ask the agent for a new card."];
  }
}

function outputNotes(ran) {
  if (ran.withheld !== undefined) return [`Its output is withheld: it looks like it holds ${ran.withheld}.`];
  if (ran.output === undefined) return [];
  if (ran.output.trim() === '') return ['It printed nothing.'];
  return ran.cut === true ? [`Only the last ${MAX_RUN_OUTPUT} characters of its output are kept.`] : [];
}

/** What both decks draw of a Run card, or null for any other item. `notes` are whole sentences, so neither deck words one. `asks` is for a test. */
export function runCard(item, now, asks = windowsAsks) {
  if (!item?.run) return null;
  const { run, ran } = item;
  return {
    by: item.author === undefined ? 'pilot' : authorKind(item.author),
    command: run.command,
    ...(run.name === undefined ? {} : { name: run.name }),
    program: run.program,
    args: run.args,
    dir: run.dir,
    notes: [
      ...(run.name === undefined ? ['The command is passed to this program as its last argument.'] : []),
      ...namedCharacters(run),
      ...(isMarked(run) ? ['The agent says it needs administrator rights.'] : []),
      ...progressOf(item, now, asks),
    ],
    print: printOf(run),
    canRun: ran === undefined && isOpen(item) && isFresh(item, now) && (!isMarked(run) || isWindows()),
    canStop: isUnderWay(item) && ran.stopAt === undefined,
    state: ran?.state ?? 'waiting',
    ...(ran?.code === undefined ? {} : { code: ran.code }),
    ...(ran?.output === undefined || ran.withheld !== undefined ? {} : { output: ran.output }),
  };
}
