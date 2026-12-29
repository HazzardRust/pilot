/**
 * Standard steps (standard-steps L3): one list per machine of the steps the user is often given, each with one fixed
 * wording, so a step reads the same on every ticket. An agent names a step inline, `{"step":"<name>","<part>":"…"}`,
 * and the deck writes the wording out once, as the step is posted (A6): a posted procedure keeps its text.
 *
 * The list is the shipped five with the store's `standardSteps` on top (A9). The store holds only a step somebody
 * added or changed, whole, so an update of pilot never rewords one the user corrected.
 */

import { isOneLine } from './items-bounds.mjs';
import { messagesOf, sameRepo } from './items.mjs';
import { currentTree, readDeck, refuseCredentials, writeDeck } from './store-core.mjs';
import { DeckRefusal, listItems, postItem, recordsFor } from './store.mjs';

const OPEN_WITH_RUN = 'Press the Windows key and R, paste `{file}` and press Enter';
const SHIPPED = [
  { name: 'open the test deck', do: OPEN_WITH_RUN, see: 'your browser opens the test deck, signed in', fixed: 'deck-open.html' },
  { name: 'sign in to an app', do: 'Open {address} and sign in as {account}; the password is in {where}', see: '{result}' },
  { name: 'find the Rune window', do: 'On the Windows taskbar, click the window named {title}', see: 'it comes to the front, showing {view}' },
  { name: 'play a file', do: OPEN_WITH_RUN, see: 'it opens and plays: {result}' },
  { name: 'run a command', do: 'In {shell}, in `{folder}`, run `{command}`', see: '{result}' },
];

const FIELDS = ['do', 'see', 'fixed'];
const MAX_FIELD_CHARS = 200;
const MIN_FIXED_CHARS = 8;
const MAX_RECENT = 200;
const MAX_FOLDER_CHARS = 260;

const PART = /\{([a-z][\w -]*)\}/gi;
/** A reply is a batch of steps when it numbers them, as the walkthrough skill has QA write it. */
const BATCH = /\bStep \d+ of \d+/i;
const FENCED = /^ {0,3}(`{3,}|~{3,}).*\n[\s\S]*?(?:^ {0,3}\1[`~]*[ \t]*$|(?![\s\S]))/gm;
/** How an agent names a step, as a refusal and `pilot steps` show it. */
export const FORM = '{"step":"<name>","<part>":"<value>"}';

export const wordingOf = (step) => `${step.do} → ${step.see}`;
export const partsOf = (step) => [...new Set([...wordingOf(step).matchAll(PART)].map(([, part]) => part))];

const isStep = (entry) => ['name', 'do', 'see'].every((field) => typeof entry?.[field] === 'string');
/** The store's own entries; a store from before this list, or a malformed entry, has none. */
const storedSteps = (deck) => (Array.isArray(deck.standardSteps) ? deck.standardSteps.filter(isStep) : []);

/** The list: each shipped step, or the store's change of it in its place, then the steps added here. */
export function listedSteps() {
  const stored = storedSteps(currentTree());
  const changed = (name) => stored.find((step) => step.name === name);
  const added = stored.filter((step) => !SHIPPED.some((shipped) => shipped.name === step.name));
  return [...SHIPPED.map((step) => changed(step.name) ?? step), ...added];
}

/** Where the JSON object opening at `start` ends, its strings skipped, or -1 when it never closes. */
function objectEnd(text, start) {
  let quoted = false;
  let depth = 0;
  for (let at = start; at < text.length; at += 1) {
    const char = text[at];
    if (quoted) {
      if (char === '\\') at += 1;
      else if (char === '"') quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === '{') depth += 1;
    else if (char === '}' && (depth -= 1) === 0) return at + 1;
  }
  return -1;
}

/** Each named step in `text` as `{ start, end, given }`. One inside a fenced block is an example, left as it is. */
function namedSteps(text, where) {
  const fences = [...text.matchAll(FENCED)].map((fence) => [fence.index, fence.index + fence[0].length]);
  const found = [];
  for (const { index: start } of text.matchAll(/\{\s*"step"\s*:/g)) {
    if (start < (found.at(-1)?.end ?? 0) || fences.some(([from, to]) => start >= from && start < to)) continue;
    const end = objectEnd(text, start);
    let given;
    try {
      given = JSON.parse(text.slice(start, end === -1 ? undefined : end));
    } catch {
      throw new DeckRefusal(`${where} holds a named step that is not readable JSON; write it ${FORM}, each \\ in a path as /`);
    }
    found.push({ start, end, given });
  }
  return found;
}

/** The named step `given` written out, or a refusal naming the step or the part. */
function written(given, steps, where) {
  const { step: name, ...values } = given;
  const step = steps.find((each) => each.name === name);
  const refuse = (why) => {
    throw new DeckRefusal(`${where}: ${why}`);
  };
  if (!step) refuse(`no standard step is called ${JSON.stringify(name)}; the list has ${steps.map((each) => `"${each.name}"`).join(', ')}`);
  const parts = partsOf(step);
  const extra = Object.keys(values).find((part) => !parts.includes(part));
  if (extra !== undefined) refuse(`the standard step "${name}" has no part "${extra}"; its parts are ${parts.join(', ') || 'none'}`);
  for (const part of parts) {
    const value = Object.hasOwn(values, part) ? values[part] : undefined;
    if (typeof value !== 'string' || value.trim() === '') refuse(`the standard step "${name}" is missing its part "${part}"`);
    if (!isOneLine(value) || /[`\p{Cc}]/u.test(value)) {
      refuse(`the part "${part}" of the standard step "${name}" must be one line with no backtick or control character; put a longer command in a fenced block in the body, and write each \\ in a path as /`);
    }
  }
  // One pass with a function, so a value holding `{file}` or `$&` stays as given.
  return wordingOf(step).replace(PART, (_, part) => values[part]);
}

/** The listed wording as a pattern, any value in its parts, so a line an agent copied from a written step passes. */
function wordingPattern(step) {
  const literal = wordingOf(step).split(PART).map((piece, at) => (at % 2 ? '[^`\\n]+?' : piece.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  // A part that ends the wording takes the rest of the line: a lazy one would stop at its value's first character.
  return new RegExp(literal.join('').replace(/\]\+\?$/, ']+'), 'g');
}

/** Refuses a line of `text` that words a listed step freely: it holds the step's fixed part outside the step's own wording. */
function refuseFreeWorded(text, steps, where) {
  for (const step of steps.filter((each) => each.fixed)) {
    const fixed = step.fixed.toLowerCase();
    for (const line of text.split(/\r?\n/)) {
      if (!line.toLowerCase().includes(fixed) || !line.replace(wordingPattern(step), '').toLowerCase().includes(fixed)) continue;
      const form = JSON.stringify(Object.fromEntries([['step', step.name], ...partsOf(step).map((part) => [part, '…'])]));
      throw new DeckRefusal(`${where} words the standard step "${step.name}" freely (it holds \`${step.fixed}\`); name it instead: ${form}`);
    }
  }
}

/** `text` with its named steps written out, its other words checked for a listed step's fixed part when `checked`. */
function wordText(text, where, checked = true) {
  if (typeof text !== 'string') return text;
  const steps = listedSteps();
  let out = '';
  let rest = '';
  let from = 0;
  for (const { start, end, given } of namedSteps(text, where)) {
    out += text.slice(from, start) + written(given, steps, where);
    rest += text.slice(from, start);
    from = end;
  }
  if (checked) refuseFreeWorded(rest + text.slice(from), steps, where);
  return out + text.slice(from);
}

/**
 * A deck tool's arguments with each named step written out, before anything is stored: a walkthrough's `screens` and
 * `login`, a reply's `text`, a human step. An unknown name, a missing part or a free-worded listed step is refused.
 */
export function wordSteps(name, args) {
  if (name === 'deck_post') {
    const worded = { ...args };
    if (Array.isArray(args?.screens)) worded.screens = args.screens.map((step, at) => wordText(step, `step ${at + 1}`));
    if (args?.login !== undefined) worded.login = wordText(args.login, 'login');
    return worded;
  }
  if (name === 'deck_reply' && args?.text !== undefined) return { ...args, text: wordText(args.text, 'the reply', BATCH.test(args.text)) };
  if (name === 'deck_status' && args?.step !== undefined) return { ...args, step: wordText(args.step, 'the human step') };
  return args;
}

/** The step `given` describes, over what the list has: a field left out keeps its value, and an empty `fixed` drops it. */
function checkedStep(given, listed) {
  const step = { name: given.name };
  for (const field of FIELDS) {
    const value = given[field] === undefined ? listed?.[field] : given[field];
    if (field === 'fixed' && (value === undefined || value === '')) continue;
    if (typeof value !== 'string' || value.trim() === '') throw new DeckRefusal(`the step "${given.name}" needs ${field}, one line of text`);
    step[field] = value.trim();
  }
  for (const [field, value] of Object.entries(step)) {
    if (value.length > MAX_FIELD_CHARS || !isOneLine(value)) throw new DeckRefusal(`${field} must be one line of at most ${MAX_FIELD_CHARS} characters`);
  }
  if (step.fixed !== undefined && step.fixed.length < MIN_FIXED_CHARS) throw new DeckRefusal(`fixed must be at least ${MIN_FIXED_CHARS} characters, or it would catch other steps`);
  if (partsOf(step).includes('step')) throw new DeckRefusal('a part cannot be called "step": that key names the step');
  return step;
}

/**
 * Tells the user a listed step's words changed, in the change's own write: a thread already closed, so it stands under
 * Notifications until seen, asks nothing and holds no gate.
 */
function writeReworded(deck, before, step) {
  const body = `It now reads:\n\n${wordingOf(step)}\n\nBefore:\n\n${wordingOf(before)}\n\nChanged from \`${step.changedFrom}\`. Procedures already posted keep their text.`;
  const close = (_, item) => Object.assign(item, { resolution: `Changed from ${step.changedFrom}`, resolvedAt: item.postedAt, resolvedBy: 'deck', notice: true });
  postItem({ kind: 'question', title: `Standard step reworded: ${step.name}`, body }, undefined, close, deck);
}

/** Adds or changes one step, marked with the folder it came `from`, or with `drop: true` removes the store's entry, and answers the list as it now is. */
export function setStep(given, from) {
  const { name, drop, ...fields } = given ?? {};
  if (typeof name !== 'string' || name.trim() === '') throw new DeckRefusal("name is missing: the step's name");
  const unknown = Object.keys(fields).find((field) => !FIELDS.includes(field));
  if (unknown !== undefined) throw new DeckRefusal(`${unknown} is not a field of a step; it takes name, ${FIELDS.join(', ')} or drop`);
  if (drop !== undefined && drop !== true) throw new DeckRefusal('drop is true or left out');
  const deck = readDeck();
  const stored = storedSteps(deck);
  const key = name.trim();
  const others = stored.filter((step) => step.name !== key);
  if (drop) {
    if (others.length === stored.length) throw new DeckRefusal(`"${key}" has no change of yours to drop`);
    deck.standardSteps = others;
  } else {
    const listed = listedSteps().find((step) => step.name === key);
    if (listed && Object.keys(fields).length === 0) throw new DeckRefusal(`"${key}" is given no change: send do, see, fixed or drop`);
    const changedFrom = from?.replace(/\\/g, '/').replace(/[\s`]+/g, ' ').slice(0, MAX_FOLDER_CHARS) || 'a folder it did not name';
    const step = { ...checkedStep({ ...fields, name: key }, listed), changedAt: new Date().toISOString(), changedFrom };
    refuseCredentials('this step', Object.values(step).join('\n'));
    deck.standardSteps = [...others, step];
    if (listed && wordingOf(listed) !== wordingOf(step)) {
      writeReworded(deck, listed, step);
      return listedSteps();
    }
  }
  writeDeck(deck);
  return listedSteps();
}

/** The newest 200 lines `repo`'s user was given in the four places, newest first, for the auditor (A11). */
export function recentSteps(repo) {
  const lines = [];
  const add = (at, ticket, texts) => {
    for (const text of texts) if (typeof text === 'string' && text.trim() !== '') lines.push({ at: at ?? '', ...(ticket ? { ticket } : {}), text: text.trim() });
  };
  for (const item of listItems().filter((each) => sameRepo(each.repo, repo))) {
    add(item.postedAt, item.ticket, [item.login, ...(Array.isArray(item.screens) ? item.screens : [])]);
    for (const message of messagesOf(item)) {
      if (message?.from !== 'user' && BATCH.test(message?.text)) add(message.repliedAt, item.ticket, message.text.split(/\r?\n/));
    }
  }
  for (const record of recordsFor(repo)) add(record.updatedAt, record.ticket, (record.humanSteps ?? []).map((step) => step?.text));
  return lines.sort((a, b) => b.at.localeCompare(a.at)).slice(0, MAX_RECENT);
}
