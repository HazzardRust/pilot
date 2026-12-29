/**
 * Whether a blocked step is posted as a blocking item (yellow-lane spec 7, L5, A1): a question
 * or walkthrough titled `Blocked:`, as gate-no-stall's `hooks/lib/blocked.js` writes it, that
 * names a ticket holds that ticket's gate2 only with `blocking: true`. Pure: the fields in, the gaps
 * out, so `postItem` refuses before it reads the store and never sets the flag itself.
 */

import { CLOSED_WITH, KIND_QUESTION, KIND_WALKTHROUGH, authorKind, isBlocking, isOpen, lastSaid, messagesOf } from './items.mjs';

const CHECKED = new Set([KIND_QUESTION, KIND_WALKTHROUGH]);
const GAP = 'a blocked step is a blocking item: post it with blocking: true';
const UNFENCED = 'is a command outside a fenced block: put it in a ```bash or ```powershell fence, so it copies whole';
const SKIP_ONLY = 'a blocked step recommends Skip it, the only default the deck takes for it';

/** The option a blocked step goes on without (blocking-bar spec 3, A4); equals `hooks/lib/blocked.js`'s `SKIP`, which is CommonJS. */
export const SKIP_IT = 'Skip it';

export const isBlockedTitle = (title) => typeof title === 'string' && title.startsWith('Blocked:');

/** A blocking item Assume the default can answer: one with a `recommended`, so never a debt step (stuck-stash spec 5, QA-F1). */
export const hasDefault = (item) => isBlocking(item) && typeof item.recommended === 'string';

/** A positional argument: never a flag (`-`), an argument file (`@`), or a boolean a flag takes (tsc's `--noEmit false`). */
const ARG = '(?!(?:true|false)(?:\\s|$))[^\\s@-]\\S*';
/** A flag that takes a value, as `--flag=value` or `--flag value`. */
const valued = (names) => `(?:${names})(?:=\\S+|\\s+${ARG})`;
/** `head` followed only by positional arguments and the read-only `flags` it names; any other flag fails the family. */
const only = (head, flags) => new RegExp(`^${head}(?:\\s+(?:${flags ? `${flags}|` : ''}${ARG}))*$`);

/**
 * The check-only command families (stuck-stash spec 5, A2 narrowed per itm_762dbb5901b1), one per family, matched on a
 * trimmed segment: each only reads or measures, so skipping it leaves nothing owed. An allowlist twice over: of
 * families, and of the read-only flags each family that runs code may take, so an unknown family or flag is a stash,
 * not debt. The readers' flags cannot write or run anything; a family whose flags can (rg, git, a linter, a suite) stashes.
 */
const CHECK_ONLY = Object.freeze([
  /^cd(\s|$)/,
  /^(ls|cat|head|tail|wc|grep)(\s|$)/,
  only('npx\\s+madge', `-c|--circular|--warning|--json|--no-spinner|--no-color|${valued('--extensions')}`),
  only('npx\\s+jscpd', `--silent|${valued('--min-lines|--min-tokens|--threshold|--format|--ignore|--pattern')}`),
  only('npx\\s+@action-validator\\/cli'),
]);

/** The hook's cut of a title: one this long may hide an owed tail. */
const TITLE_MOST = 80;
/** Where the hook cut a `Command:` line before it fenced a command: one this long may hide an owed tail too. */
const OLD_COMMAND_MOST = 600;
/** A whole-word redirection that only merges or discards output, replaced by a space so no words join. */
const HARMLESS_REDIRECT = /(^|\s)\d?>(&\d|\s*\/dev\/null)(?=\s|$)/g;
/**
 * What may write or run anything inside a segment, or hide a flag from the allowlists: any other redirect, a
 * substitution or expansion (`$IFS` splits one word into a flag), a glob, a group, a quote or escape, or a control character.
 */
const UNCHECKABLE = /['"\\<>`$*?[(){}\x00-\x08\x0b-\x1f\x7f\x85\p{Zl}\p{Zp}]/u;

/** Whether skipping `command` leaves nothing owed: every segment split on `&&`, `||`, `;`, `|`, `&` or a newline is check-only. */
export function skipLeavesNothing(command) {
  if (typeof command !== 'string') return false;
  const bare = command.replace(HARMLESS_REDIRECT, ' ');
  return !UNCHECKABLE.test(bare) && bare.split(/&&|\|\||[;|&\n]/).every((segment) => CHECK_ONLY.some((family) => family.test(segment.trim())));
}

/**
 * The command in the body's first fence, or undefined with none: to the last line its marker opens, or to the end, so a
 * second fence a hand-written body adds is swept in and fails `CHECK_ONLY`. The hook's own marker is longer than any run
 * of backticks in its command, and every field around it is one line, so its command comes back exactly.
 */
function fencedCommand(body) {
  const open = typeof body === 'string' ? /^ {0,3}(`{3,})[^\n`]*\n/m.exec(body) : null;
  if (open === null || /^Command: /m.test(body.slice(0, open.index))) return undefined; // an old body's fence is part of its command
  const rest = body.slice(open.index + open[0].length);
  const close = rest.lastIndexOf(`\n${open[1]}`);
  return close === -1 ? rest : rest.slice(0, close);
}

/** A question's length against the deck's limit: a blocked step's fenced command is not counted, since it is never cut. */
export const questionLength = (title, body) => body.length - (isBlockedTitle(title) ? (fencedCommand(body)?.length ?? 0) : 0);

/** The body the hook wrote before it fenced a command: a session still on that plugin posts it, and it is no agent's to fix. */
const OLD_HOOK = /\n\nAgent: [^\n]*\n\nRun it yourself and press I ran it/;
/** A `Command:` line's value when it is a tool's name, not a command: `Agent`, `mcp__github__merge`. */
const TOOL_NAME = /^(?:[A-Z][A-Za-z]*|mcp__\S+)$/;

/** The gap of a hand-written body whose `Command:` line, above any fence, holds a command; it never echoes the command. */
function unfencedCommandGaps(body) {
  if (typeof body !== 'string' || OLD_HOOK.test(body)) return [];
  const above = body.split(/^ {0,3}`{3,}/m)[0].split('\n');
  const line = above.findIndex((each) => each.startsWith('Command: ') && !TOOL_NAME.test(each.slice('Command: '.length).trim()));
  return line === -1 ? [] : [`line ${line + 1} ${UNFENCED}`];
}

/**
 * A blocked step's command: the body's fenced one, else its text from `Command:` to the hook's last `Reason:` line, else
 * the title after `Blocked:`; none when an old line or the title may have been cut. Never the first line alone, since a
 * command may span lines; whatever else is swept in only fails `CHECK_ONLY`.
 */
function commandOf(title, body) {
  const fenced = fencedCommand(body);
  if (fenced !== undefined) return fenced;
  const from = typeof body === 'string' ? /^Command: ([\s\S]*)/m.exec(body)?.[1] : undefined;
  if (!from) return title.length >= 'Blocked: '.length + TITLE_MOST ? '' : title.slice('Blocked:'.length).trim();
  const reason = from.lastIndexOf('\n\nReason: ');
  const command = reason === -1 ? from : from.slice(0, reason);
  return command.length >= OLD_COMMAND_MOST ? '' : command;
}

/**
 * A post's fields with a debt step's Skip it taken out (stuck-stash spec 5, A2): a ticketed `Blocked:` question whose
 * command is not `skipLeavesNothing` loses `SKIP_IT` from `options` and as `recommended`, so it never defaults and its
 * ticket yields. Any other post is returned as is, and so is a recommendation other than Skip it, which
 * `blockedShapeGaps` refuses: the deck strips only its own default, never one it was not offered.
 */
export function blockedStepFields(fields) {
  const { kind, title, body, ticket, options, recommended, ...rest } = fields;
  if (kind !== KIND_QUESTION || ticket === undefined || !isBlockedTitle(title) || skipLeavesNothing(commandOf(title, body))) return fields;
  const kept = { kind, title, body, ticket, ...rest };
  const left = Array.isArray(options) ? options.filter((option) => option !== SKIP_IT) : options;
  if (left !== undefined && left?.length !== 0) kept.options = left; // never an empty list, which the deck would refuse
  return recommended === undefined || recommended === SKIP_IT ? kept : { ...kept, recommended };
}

/**
 * The gaps in a post's fields, `[]` unless it is a ticketed `Blocked:` question or walkthrough not marked blocking, or
 * a ticketed `Blocked:` question recommending anything but `SKIP_IT` (blocking-bar spec 4, A4): the deck's default for
 * a blocked step can only ever be Skip it. One with no `recommended` has no default and waits on the user. Ticketed or
 * not, a command left on a hand-written `Command:` line is a gap: it has no Copy (standard-steps spec 8).
 */
export function blockedShapeGaps({ kind, title, ticket, blocking, recommended, body }) {
  if (!CHECKED.has(kind) || !isBlockedTitle(title)) return [];
  const unfenced = unfencedCommandGaps(body);
  if (ticket === undefined) return unfenced;
  const gaps = blocking === true ? unfenced : [GAP, ...unfenced];
  return kind === KIND_QUESTION && recommended !== undefined && recommended !== SKIP_IT ? [...gaps, SKIP_ONLY] : gaps;
}

/**
 * A blocked step as `hooks/lib/blocked.js` posts it (blocking-bar spec 3, L3): a question titled `Blocked:` naming a
 * ticket and recommending `SKIP_IT`. Never the title alone, so a blocking question that merely borrows the title keeps its wait.
 */
export const isBlockedStep = (item) =>
  item?.kind === KIND_QUESTION && isBlockedTitle(item.title) && item.ticket !== undefined && item.recommended === SKIP_IT;

/**
 * The blocked steps of `ticketId` the deck skipped on its own (blocking-bar spec 6, L5): closed with the deck's
 * `default: true` reply last, so one the user answered, even `SKIP_IT`, is not listed. `command` is the title after `Blocked:`.
 */
export const skippedSteps = (items, ticketId) => items
  .filter((item) => isBlockedStep(item) && item.ticket === ticketId && !isOpen(item) && lastSaid(item)?.default === true)
  .map((item) => ({ id: item.id, command: item.title.slice('Blocked:'.length).trim() }));

/**
 * The prefixes of the pilot's close of a blocking question it no longer needs (blocking-close spec 1,
 * L2, ADR 0178): `Moot: <why>` when the answer stopped mattering, `Assumed: <what>` when it went ahead on one.
 */
export const PILOT_CLOSES = Object.freeze(['Moot:', 'Assumed:']);

/** The prefix a resolution claims a pilot close with, or undefined. */
export const pilotCloseClaimed = (resolution) =>
  typeof resolution === 'string' ? PILOT_CLOSES.find((prefix) => resolution.startsWith(prefix)) : undefined;

/**
 * Whether this close of a blocking item is the pilot's to make without the user (L1, L3): a question
 * marked blocking, never a proposal (a walkthrough, signoff or gate is a press), closed by the pilot as
 * stamped (an unstamped caller is not trusted with it), with a `PILOT_CLOSES` prefix and a reason. The
 * user's reopen of such a close leaves its `Closed with:` line in the thread (`reopenItem`), and that
 * line is the veto (spec 6, L4): from then on only the user's answer clears the question.
 */
export function isPilotClose(item, resolution, author) {
  const prefix = pilotCloseClaimed(resolution);
  return mayPilotClose(item)
    && typeof author === 'string' && authorKind(author) === 'pilot'
    && prefix !== undefined && resolution.slice(prefix.length).trim() !== '';
}

/** Whether the user reopened a pilot close of `item` (spec 6, L4): its `Closed with:` line is in the thread. */
export const isVetoed = (item) => messagesOf(item).some((message) => typeof message?.text === 'string'
  && PILOT_CLOSES.some((vetoed) => message.text.startsWith(`${CLOSED_WITH} ${vetoed}`)));

/** Whether `item` is one a pilot close may clear at all: a blocking question, never a proposal, the user has not vetoed. */
export const mayPilotClose = (item) =>
  item?.kind === KIND_QUESTION && item.blocking === true && item.proposal !== true && !isVetoed(item);
