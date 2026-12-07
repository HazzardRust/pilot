/**
 * Whether a blocked step is posted as a blocking item (yellow-lane spec 7, L5, A1): a question
 * or walkthrough titled `Blocked:`, as gate-no-stall's `hooks/lib/blocked.js` writes it, that
 * names a ticket holds that ticket's gate2 only with `blocking: true`. Pure: the fields in, the gaps
 * out, so `postItem` refuses before it reads the store and never sets the flag itself.
 */

import { CLOSED_WITH, KIND_QUESTION, KIND_WALKTHROUGH, authorKind, isOpen, lastSaid, messagesOf } from './items.mjs';

const CHECKED = new Set([KIND_QUESTION, KIND_WALKTHROUGH]);
const GAP = 'a blocked step is a blocking item: post it with blocking: true';
const SKIP_ONLY = 'a blocked step recommends Skip it, the only default the deck takes for it';

/** The option a blocked step goes on without (blocking-bar spec 3, A4); equals `hooks/lib/blocked.js`'s `SKIP`, which is CommonJS. */
export const SKIP_IT = 'Skip it';

export const isBlockedTitle = (title) => typeof title === 'string' && title.startsWith('Blocked:');

/** A family's flags that write a file or run a program, refused anywhere after its name (`=value` or ` value` alike). */
const without = (flags) => `(?![\\s\\S]*\\s(?:${flags})(?:[=\\s]|$))`;
const TOOL_WRITES = '-o|-c|-f|-b|--output\\S*|--out-?[Dd]ir|--out-?[Ff]ile|--config|--cache\\S*|--fix\\S*|--format|--rulesdir|--plugin|'
  + '--resolve-plugins-relative-to|--incremental|--tsBuildInfoFile|--generateTrace|--build|--declaration\\S*|false|true|'
  + '--image|--dot|--webpack-config|--ts-config|--reporters?|--store';
const TEST_RUNS = '-r|-e|-p|--import|--require|--loader|--experimental-loader|--eval|--print|--env-file|--script-shell|'
  + '--test-reporter-destination|--test-update-snapshots';

/**
 * The check-only command families (stuck-stash spec 5, A2), one per family, matched on a trimmed segment: each only
 * reads or measures, so skipping it leaves nothing owed. An allowlist of families, so a missing family is a stash, not
 * debt; within a family, its known writing or code-loading flags are refused. Running a suite is check-only by A2.
 */
export const CHECK_ONLY = Object.freeze([
  /^cd(\s|$)/,
  /^(ls|cat|head|tail|wc|grep)(\s|$)/,
  new RegExp(`^rg${without('--pre\\S*|--hostname-bin')}(\\s|$)`),
  new RegExp(`^git(\\s+-C\\s+\\S+)?\\s+(status|log|diff|show|rev-parse)${without('--output\\S*|--ext-diff|--textconv|-o')}(\\s|$)`),
  new RegExp(`^npx\\s+(jscpd|madge|@action-validator\\/cli|eslint|tsc\\s+--noEmit)${without(TOOL_WRITES)}(\\s|$)`),
  new RegExp(`^node\\s+--test${without(TEST_RUNS)}(\\s|$)`),
  new RegExp(`^npm\\s+test${without(TEST_RUNS)}(\\s|$)`),
  new RegExp(`^pilot\\s+test${without(TEST_RUNS)}(\\s|$)`),
]);

/** The hook's cut of a `Command:` line (`hooks/lib/blocked.js`'s `COMMAND_MOST`), and of a title: one this long may hide an owed tail. */
const COMMAND_MOST = 600;
const TITLE_MOST = 80;
/** A whole-word redirection that only merges or discards output, replaced by a space so no words join. */
const HARMLESS_REDIRECT = /(^|\s)\d?>(&\d|\s*\/dev\/null)(?=\s|$)/g;
/** What may write or run anything inside a segment: any other redirect, a substitution, a group, or a control character. */
const UNCHECKABLE = /[<>`(){}\x00-\x08\x0b-\x1f\x7f\x85\p{Zl}\p{Zp}]|\$\(/u;

/** Whether skipping `command` leaves nothing owed: every segment split on `&&`, `||`, `;`, `|`, `&` or a newline is check-only. */
export function skipLeavesNothing(command) {
  if (typeof command !== 'string' || command.length >= COMMAND_MOST) return false;
  const bare = command.replace(HARMLESS_REDIRECT, ' ');
  return !UNCHECKABLE.test(bare) && bare.split(/&&|\|\||[;|&\n]/).every((segment) => CHECK_ONLY.some((family) => family.test(segment.trim())));
}

/**
 * A blocked step's command: the body from `Command:` to the hook's last `Reason:` line, else the title after `Blocked:`
 * (none when the title may have been cut). Never the first line alone, since a command may span lines; whatever else is
 * swept in only fails `CHECK_ONLY`.
 */
function commandOf(title, body) {
  const from = typeof body === 'string' ? /^Command: ([\s\S]*)/m.exec(body)?.[1] : undefined;
  if (!from) return title.length >= 'Blocked: '.length + TITLE_MOST ? '' : title.slice('Blocked:'.length).trim();
  const reason = from.lastIndexOf('\n\nReason: ');
  return reason === -1 ? from : from.slice(0, reason);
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
 * a blocked step can only ever be Skip it. One with no `recommended` has no default and waits on the user.
 */
export function blockedShapeGaps({ kind, title, ticket, blocking, recommended }) {
  if (!CHECKED.has(kind) || ticket === undefined || !isBlockedTitle(title)) return [];
  const gaps = blocking === true ? [] : [GAP];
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
