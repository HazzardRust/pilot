/**
 * The store's core (audit-f1-f7 S13, ADR 0113): the constants, DeckRefusal, the credential
 * refusal (its scan is `deck/credential.mjs`'s, re-exported), `readDeck` and `writeDeck`, the validators, and the added-deck and tab helpers.
 * Moved whole from `deck/store.mjs`, which re-exports the public names; the private helpers
 * the other store modules need are exported at the foot. Imported only by store modules (L3).
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { findCredential } from './credential.mjs';
import { baseOf, draftOf, settle } from './deck-draft.mjs';
import { gateHolds } from './gate-holds.mjs';
import { storeDir } from './store-dir.mjs';
import { saveAt, treeAt } from './store-tree.mjs';

import {
  ASSUME_DEFAULT,
  KIND_CHAT,
  KIND_GATE2,
  KIND_QUESTION,
  KIND_TICKET,
  MAX_OPTIONS,
  authorKind,
  buttonsFor,
  extraFieldsFor,
  isOpen,
  mergeDecisionOf,
  specFor,
  stateOf,
  ticketQueueOf,
} from './items.mjs';
import {
  freshRuns,
  liveRuns,
  repoKey,
  sameRepo,
} from './runs.mjs';
import { tabFor, tabsOf } from './tabs.mjs';
import { andList } from './tools.mjs';

const STORE_FILENAME = 'deck.json';

/**
 * The most text the deck will take in one field, wherever it came from. It lives here
 * rather than in the server because the store is the thing both paths share: the HTTP
 * form stops reading at this many bytes, and `deck_post` over MCP is held to the same
 * number. Without it a pilot pasting a whole log file could put a megabyte on the deck
 * that the browser then has to render.
 */
export const MAX_TEXT_BYTES = 64 * 1024;

/**
 * The most replies one `deck_wait` hands back. A pilot that was away while the user
 * answered six threads should hear about all six, but a deck with a hundred replies on
 * it must not arrive in an agent's context in one go.
 */
export const MAX_WAIT_REPLIES = 20;

/**
 * Refusal of something the caller asked for: bad input, or a credential. `status` says
 * which refusal, where a caller tells them apart (Start and End: 403, 400, 404, 409).
 */
export class DeckRefusal extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'DeckRefusal';
    this.status = status;
  }
}

/**
 * The one refusal a gate2's post and its Sign off share (yellow-lane L3): what holds it, and the way past, true of a
 * walkthrough and a debt step too, which offer no Assume the default (stuck-stash spec 5).
 */
export function gate2Refusal(gate, ticket, blocking) {
  return new DeckRefusal(
    `${gate} waits on ${blocking.length} open blocking item(s) on ticket ${ticket}: ${blocking.join(', ')}; answer them first (${ASSUME_DEFAULT} answers only one with a default)`,
  );
}

export { findCredential };

/** Every string in `value`, however deep it sits in objects and lists. */
const stringsIn = (value) => {
  if (typeof value === 'string') return [value];
  if (value !== null && typeof value === 'object') return Object.values(value).flatMap(stringsIn);
  return [];
};

function refuseCredentials(where, text) {
  const found = findCredential(text);
  if (found) {
    throw new DeckRefusal(
      `the deck refuses to store ${where}: it contains what looks like ${found}. ` +
        'Post the name of the credential, never its value.',
    );
  }
}

export { defaultStoreDir, storeDir } from './store-dir.mjs';
export { upgradeStore } from './store-file.mjs';

export function storeFile() {
  return path.join(storeDir(), STORE_FILENAME);
}

/** After `readOnlyStore()`, the view worker's, this thread's reads throw this where they would recover a corrupt store (L6). */
export class StoreNeedsWriter extends Error {}
let readOnly = false;
export function readOnlyStore() {
  readOnly = true;
}

const refuseWrite = (what) => {
  if (readOnly) throw new StoreNeedsWriter(`deck store ${storeFile()} ${what}, which only the deck's main thread does`);
};

/** The shared tree, for `deckSnapshot`: only what changed since this process last read or wrote the store is read. */
export const currentTree = () => treeAt(storeDir(), refuseWrite);

/** A draft over the shared tree (deck-in-memory L3): the caller's own to edit, seen by nobody until `writeDeck`. */
function readDeck() {
  return draftOf(currentTree());
}

/** Saves a draft `readDeck` gave: the rows it changed, in one transaction. All of it is stored when this returns, or none and it throws. */
function writeDeck(draft) {
  const before = baseOf(draft);
  saveAt(storeDir(), before, settle(draft));
}

/**
 * How far the deck has counted. A deck written by slice 1 has no counter and no
 * sequence numbers on its replies, and must not be called unreadable for it: every
 * reply on it is "already seen", which is the right answer for a session starting now.
 */
function seqOf(deck) {
  return Number.isInteger(deck.seq) ? deck.seq : 0;
}

/** The runs on a deck, tolerating one written before runs existed. */
function runsOf(deck) {
  return Array.isArray(deck.runs) ? deck.runs : [];
}

/** The numbers a deck has handed out, tolerating one written before it handed any. */
function decksOf(deck) {
  const decks = deck.decks;
  return decks !== null && typeof decks === 'object' && !Array.isArray(decks) ? decks : {};
}

/**
 * The number this working directory is known by, minted if it has none (L2, ADR 0023).
 *
 * A number goes out once and the count only goes up, so a directory the user
 * dismissed cannot have its number handed to the next one that appears — which is the
 * single property a number is for. Nothing but that matters here, so
 * the floor to mint above is read off *both* the counter and the numbers already in
 * the map, and neither field can be trusted alone: this is a plain JSON file the
 * unreadable-store message invites a human to move aside and look at, and a counter
 * reset while the map survives would otherwise give D1 to a second directory. A map
 * lost while the counter survives is the other half, and costs only the stability —
 * which is the recoverable half.
 *
 * The caller holds the deck it read and writes it afterwards, so minting is part of
 * that one write rather than a second one, exactly as `touchRuns` is.
 */
function mintDeckNumber(deck, repo) {
  const decks = decksOf(deck);
  const key = repoKey(repo);
  const known = decks[key];
  if (Number.isInteger(known) && known > 0) return known;

  const highest = Object.values(decks).reduce(
    (most, number) => (Number.isInteger(number) && number > most ? number : most),
    Number.isInteger(deck.deckSeq) ? deck.deckSeq : 0,
  );
  const minted = highest + 1;
  deck.deckSeq = minted;
  deck.decks = { ...decks, [key]: minted };
  return minted;
}

/**
 * Every deck's number, keyed as `repoKey` keys a directory: the folders Create offers.
 * No page draws a number (status-line-tabs L8).
 */
export function listDeckNumbers() {
  return { ...decksOf(readDeck()) };
}

function requireRepoPath(repo, doing) {
  if (typeof repo !== 'string' || repo.trim() === '') {
    throw new DeckRefusal(`repo must be the path of the directory ${doing}`);
  }
}

/**
 * Mark the runs in this repository as still working, which is what expiry
 * measures (D12): registering is one, and so is every write a session makes —
 * an item, a status table, a push-back in a thread, a resolution. What is not
 * one is the user's own reply: that is the human at the page, and a run that has
 * said nothing for two days has said nothing for two days however much the human
 * typed at it.
 *
 * Being seen is the repository's, as D12 says. Being *un-dismissed* is not: the
 * user took one run off the page, and only that run speaking puts it back (D13).
 * The two part company as soon as two sessions share a repository, which they
 * do — they are two runs and one tab (D3 of run-tabs) — because then one of them
 * writing would otherwise undo a dismissal the user aimed at the other, within
 * minutes and without the dismissed session having said anything.
 *
 * So `runId` is who wrote, when the deck knows: `deck_status` names its run. An
 * item, a push-back and a resolution carry a repository and no run id, on purpose
 * (D3 of run-tabs — an item belongs to a repository), so they revive a dismissed run only
 * when there is one record in that repository they could have come from. Where
 * the deck cannot tell, the user's click stands.
 *
 * Nothing else about the record is touched, and nothing is ever removed from the
 * file by any of this (L14). The caller holds the deck it read and writes it
 * afterwards, so a touch is part of that one write rather than a second one
 * behind it.
 */
function touchRuns(deck, repo, runId = null) {
  if (typeof repo !== 'string' || repo.trim() === '') return;
  const at = new Date().toISOString();
  const theirs = runsOf(deck).filter((run) => sameRepo(run.repo, repo));
  for (const run of theirs) {
    run.lastSeenAt = at;
    const wroteIt = runId === null ? theirs.length === 1 : run.id === runId;
    if (wroteIt) delete run.dismissedAt;
  }
}

function requireText(field, value, mostChars) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new DeckRefusal(`${field} must be a non-empty string`);
  }
  if (Buffer.byteLength(value, 'utf8') > MAX_TEXT_BYTES) {
    throw new DeckRefusal(
      `that ${field} is longer than the deck accepts (${MAX_TEXT_BYTES} bytes). ` +
        'Post a summary and a path, not the whole file.',
    );
  }
  // A field the status table has to render in one cell is held to the table's
  // own bound as well, so a slice name that table would refuse cannot reach the
  // deck through an item and then sit there joining on nothing.
  if (mostChars !== undefined && value.trim().length > mostChars) {
    // A slice is held to the table's cell; any other bounded field (a shell, QA's comment) to its own.
    throw new DeckRefusal(
      field === 'slice'
        ? `that ${field} is longer than a cell of the deck's table (${mostChars} characters). Name the slice the way your status table names it.`
        : `that ${field} is longer than the deck takes (${mostChars} characters).`,
    );
  }
  return value;
}

function requireList(field, value, most) {
  if (!Array.isArray(value)) throw new DeckRefusal(`${field} must be a list of strings`);
  if (value.length === 0) throw new DeckRefusal(`${field} must not be an empty list`);
  if (value.length > most) throw new DeckRefusal(`the deck shows at most ${most} ${field}`);
  return value.map((entry, index) => requireText(`${field}[${index}]`, entry));
}

/**
 * A kind is checked for being a name first and for being a thread type second
 * (ADR 0051), so the list's refusal never echoes a paragraph back. The bound is
 * what keeps a kind a label: it is rendered on the page and slice 4 groups by
 * it, and a kind carrying a paragraph would be a body put in the wrong field.
 */
const KIND_SHAPE = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/;

/**
 * The fields this kind carries, validated. Anything the kind has no use for is
 * refused rather than dropped: a pilot that attaches screens to a question has
 * made a mistake, and a deck that silently stored them would render nothing and
 * say nothing, which is the one outcome that teaches the pilot nothing. A blocked step (`blockedStep`) may block
 * with no `recommended`: a debt step has no default and waits on the user (stuck-stash spec 5, A2).
 */
function detailOf(kind, given, blockedStep = false) {
  const spec = specFor(kind);
  const takes = extraFieldsFor(kind);
  const detail = {};
  const buttons = buttonsFor(kind);
  if (buttons && given.options !== undefined) {
    const article = /^[aeiou]/.test(kind) ? 'an' : 'a';
    throw new DeckRefusal(`${article} ${kind}'s buttons are the deck's: ${buttons.join(' / ')}; post it without options`);
  }

  // The gate tag is retired: a gate is its own kind (thread-kinds spec 10, 12, L5, L6).
  if (given.gate !== undefined) {
    const named = given.gate === '1' || given.gate === '2' ? `gate${given.gate}` : 'gate1 or gate2';
    throw new DeckRefusal(`${/^[aeiou]/.test(kind) ? 'an' : 'a'} ${kind} carries no gate; post the gate as kind ${named}, with its evidence fields`);
  }

  for (const [name, value] of Object.entries(given)) {
    if (value === undefined) continue;
    if (Object.hasOwn(spec.refuses ?? {}, name)) throw new DeckRefusal(spec.refuses[name]);
    if (!takes.includes(name)) {
      throw new DeckRefusal(
        `a ${kind} item takes no ${name}. It takes ${takes.length ? takes.join(', ') : 'only a title and a body'}.`,
      );
    }
  }

  // After the unknown names, so a typo such as `artifact` for `artefact` is named as one.
  const missing = spec.fields.filter((field) => field.required && given[field.name] === undefined).map((field) => field.name);
  if (missing.length > 0) throw new DeckRefusal(`a ${kind} needs ${andList(missing)}`);

  // A kind with deck buttons gets them as its options here (L2), so reply, `chosenOf`,
  // `pilot wait` and the Stop hook read them as they read any options; the chain's
  // handoff, which bypasses `deck_post`, gets them by the same path.
  if (buttons) detail.options = [...buttons];
  else if (spec.options && given.options !== undefined) {
    detail.options = requireList('options', given.options, MAX_OPTIONS);
  }
  if (given.recommended !== undefined) {
    requireText('recommended', given.recommended);
    if (!detail.options?.includes(given.recommended)) {
      throw new DeckRefusal('recommended must be one of the options this item offers');
    }
    detail.recommended = given.recommended;
  }
  // Checked here, not left to the schema or a prose rule: only `true` exempts a question from every gate (yellow-lane L4).
  if (given.proposal === true && (given.ticket !== undefined || given.blocking !== undefined)) {
    throw new DeckRefusal('a proposal names no ticket and takes no blocking; post it with neither');
  }
  for (const field of spec.fields) {
    const value = given[field.name];
    if (value === undefined) continue;
    if (field.count) {
      if (!Number.isSafeInteger(value) || value < 0) throw new DeckRefusal(`a ${kind}'s ${field.name} is a whole number of 0 or more`);
      detail[field.name] = value;
      continue;
    }
    if (field.flag) {
      // Stored only when true: false is the default, and an item without it reads the same (S18). A gate1's
      // `surface` is the exception: postItem keeps its false too, so a plan tells it from one signed before the flag.
      if (typeof value !== 'boolean') throw new DeckRefusal(`a ${kind}'s ${field.name} is true or false`);
      if (value) detail[field.name] = true;
      continue;
    }
    detail[field.name] = field.list
      ? requireList(field.name, value, field.list)
      : requireText(field.name, value, field.most);
    if (field.shape) {
      // Stored as matched, and not echoed: the refusal runs before the credential check.
      if (!field.shape.test(value.trim())) throw new DeckRefusal(`a ${kind}'s ${field.name} must be ${field.means}`);
      detail[field.name] = value.trim();
    }
    if (field.only && !field.only.includes(value)) {
      throw new DeckRefusal(`a ${kind}'s ${field.name} is ${field.only.join(' or ')} or left out, not ${JSON.stringify(value)}`);
    }
  }
  if (detail.blocking && kind === KIND_QUESTION && ((detail.recommended === undefined && !blockedStep) || detail.ticket === undefined)) {
    throw new DeckRefusal(`a blocking question needs ticket, the one it blocks, and recommended, which ${ASSUME_DEFAULT} answers with`);
  }
  if (detail.blocking && detail.ticket === undefined) throw new DeckRefusal(`a blocking ${kind} needs ticket, the one it blocks`);

  return detail;
}

/** Every string an item carries, which is what the credential check reads. */
const wordsOf = (detail) => Object.values(detail).flat().join('\n');

/**
 * Who wrote a message, as the kind `authorKind` names (spec 1; L3). Nothing at
 * all for a caller the hook did not stamp — a hook posting over HTTP, a test —
 * so that message reads `pilot` exactly as one stored before authors did (L4).
 */
const bylineOf = (author) => (author === undefined ? {} : { author: authorKind(author) });

/**
 * A sign-off and a gate wait for open questions (spec 11 of run-record,
 * L22, ADR 0029). Here, in the one place every writer's post goes through, so
 * it holds for a session without the plugin's hooks, a subagent and a hand
 * `curl` alike; the refusal names what to answer first. Only a question holds
 * one back: a walkthrough, a hand-off or another sign-off is not an open decision.
 */
function refuseOverOpenQuestions(deck, { kind, repo, ticket }) {
  // Only a blocking question holds the post; a plain one holds the press (gate1-over-plain-questions L2, `gateHolds`).
  const open = gateHolds(deck.items, { kind, repo, ticket }).post;
  if (open.length === 0) return;
  if (kind === KIND_GATE2) throw gate2Refusal('a gate2', ticket, open);
  throw new DeckRefusal(
    `a ${kind} waits for the open blocking question${open.length === 1 ? '' : 's'} it would agree over; ` +
      `answer ${open.length === 1 ? 'it' : 'them'} first (${ASSUME_DEFAULT} answers only one with a default): ${open.join(', ')}`,
  );
}

/**
 * The merge step cannot be skipped silently (merge-first spec 5, L13): a gate1 waits while its
 * ticket's repository holds another open red ticket and no resolved architect item names its ticket.
 * Derived on read (L5), so there is no `merged` field to forget to write.
 */
function refuseUnmerged(items, ticket) {
  const queue = ticketQueueOf(items, ticket.repo).filter((item) => item !== ticket);
  if (queue.length === 0 || mergeDecisionOf(items, ticket.id)) return;
  throw new DeckRefusal(
    `the architect's merge step has not run for ${ticket.id}: no resolved merge thread names it ` +
      `(red queue: ${queue.map((item) => item.id).join(', ')}); resume the architect for its Merge first step; ` +
      'never deck_ticket merge it yourself',
  );
}


const newItemId = () => `itm_${crypto.randomBytes(6).toString('hex')}`;

/**
 * The repository's chat, made in the registration's own write when its `repoKey` has
 * none (L5, ADR 0031). Here, and not on a GET or a first message, so the panel's form
 * always has an item id to post to `/reply` and one chat per repository holds for
 * every writer, `postItem` refusing the kind for the rest.
 */
function addChat(deck, repo) {
  if (deck.items.some((item) => item.kind === KIND_CHAT && sameRepo(item.repo, repo))) return;
  deck.items.push({
    id: newItemId(),
    kind: KIND_CHAT,
    title: 'Chat',
    body: 'Say anything to the pilot of this repository. It answers here.',
    repo,
    postedAt: new Date().toISOString(),
    replies: [],
  });
}

/**
 * Remove an old deck's tab by hand (independence spec 18, A7). Nothing is
 * deleted: every open non-chat item of this repository is archived — what
 * `isQueued` answers for the strip's own open count, and its standing tickets and
 * reports besides (run-chaining L6), so no stale ticket chains later — and its
 * runs are dismissed, exactly as `dismissRun` marks one. Between them the tab
 * has nothing open and nothing live, which is the rule `tabsOf` already drops
 * an ended tab by (`deck/tabs.mjs`), so no third place has to learn what
 * "removed" means. `/items` and every thread still lists everything, because
 * an item is never the one thing this deck throws away (L14). The D-number
 * stays in the map and is never reused (ADR 0023): a repository that
 * registers again picks its old number back up.
 *
 * Refused while a live session is registered here (A7): the tab a live pilot
 * is writing to must not vanish out from under it. This is the one check
 * that makes the refusal real — a page that merely hid the control on a live
 * tab and trusted the click never to arrive would not be one.
 */
export function removeDeck(repo) {
  requireRepoPath(repo, 'whose tab you are removing');
  const deck = readDeck();

  if (liveRuns(runsOf(deck)).some((run) => sameRepo(run.repo, repo))) {
    throw new DeckRefusal('a live session is registered here: its tab cannot be removed while it is running');
  }

  const now = new Date().toISOString();
  for (const item of deck.items) {
    // A chat is never closed; every other open item goes, standing kinds and user threads included.
    if (sameRepo(item.repo, repo) && isOpen(item) && item.kind !== KIND_CHAT) {
      item.resolution = 'archived with its deck';
      item.resolvedAt = now;
      // A closed ticket is no longer live (ticket-states L9), so a reopen cannot revive a second one.
      delete item.live;
    }
  }
  for (const run of runsOf(deck)) {
    if (sameRepo(run.repo, repo)) run.dismissedAt = now;
  }
  // An added directory's tab is its entry (L3), so Close drops it and the tab goes.
  deck.added = addedOf(deck).filter((entry) => !sameRepo(entry.repo, repo));

  writeDeck(deck);
}

/** The directories added by path, tolerating a store written before any was (L3). */
function addedOf(deck) {
  return Array.isArray(deck.added) ? deck.added.filter((entry) => typeof entry?.repo === 'string') : [];
}

/** Every directory the user added by path, oldest first: what `tabsOf` reads beside runs and items. */
export function listAdded() {
  return addedOf(readDeck());
}

/** The tab `repo` names among those the store alone draws, in any spelling of it, or null. */
export function storedTabFor(repo, deck = readDeck()) {
  return tabFor(tabsOf(freshRuns(runsOf(deck)), deck.items, {}, addedOf(deck)), repo);
}

/**
 * Add a directory as a deck by its path, from the strip's + (deck-polish spec 5, L3,
 * L4, ADR 0048). Checked here, on the server, because the page is not a trust
 * boundary: the path must be absolute, carry no credential, and be a directory by
 * `fs.stat`; it is stored as `fs.realpath` spells it, so a junction or a second
 * spelling of a directory already on the strip is that tab. The deck stores the path
 * and nothing more: it never reads, lists or runs anything inside it.
 *
 * Numbered and given its chat in the one write, exactly as `registerRun` does, so a
 * later run there picks up the same number and the same chat. A directory that is
 * already a tab writes nothing and comes back with `created: false`.
 */
export function addDeck(given) {
  if (typeof given !== 'string' || given.trim() === '') {
    throw new DeckRefusal('path must be the absolute path of a directory');
  }
  refuseCredentials('this path', given);
  if (!path.isAbsolute(given)) throw new DeckRefusal(`${given} is not an absolute path`);
  // Never stat'd: a UNC path makes the OS open an SMB connection, which can send
  // NTLM credentials to that host and stalls the daemon while it answers.
  if (/^[\\/]{2}/.test(given)) throw new DeckRefusal(`${given} is a network path; add a local directory`);
  let repo;
  try {
    if (!fs.statSync(given).isDirectory()) throw new DeckRefusal(`${given} is not a directory`);
    repo = fs.realpathSync.native(given);
  } catch (err) {
    if (err instanceof DeckRefusal) throw err;
    const missing = err.code === 'ENOENT' || err.code === 'ENOTDIR';
    throw new DeckRefusal(missing ? `${given} does not exist` : `${given} could not be checked (${err.code})`);
  }

  const deck = readDeck();
  if (storedTabFor(repo, deck)) return { repo, created: false };

  mintDeckNumber(deck, repo);
  addChat(deck, repo);
  deck.added = [...addedOf(deck), { repo, addedAt: new Date().toISOString() }];
  writeDeck(deck);
  return { repo, created: true };
}

/** `deck.coPilots[repoKey]` (clear-waits-co-pilot L3), `{ ticket, live, at, agent? }`, or null for none or a malformed entry. */
function storedCoPilot(deck, dir) {
  const entry = deck.coPilots?.[repoKey(dir)];
  return typeof entry?.ticket === 'string' && typeof entry.at === 'string' ? entry : null;
}

/** Release `dir`'s live co-pilot if it names `ticketId` (any, when none), stamping `at` for the turn-end check (L5); a drain outlives no release (never-stuck L6). */
function releaseIn(deck, dir, ticketId) {
  const entry = storedCoPilot(deck, dir);
  if (!entry || entry.live !== true || (ticketId !== undefined && entry.ticket !== ticketId)) return false;
  deck.coPilots[repoKey(dir)] = { ticket: entry.ticket, live: false, at: new Date().toISOString() };
  delete deck.items.find((item) => item?.id === entry.ticket && item.kind === KIND_TICKET)?.yielding;
  return true;
}

/** `coPilotFor`'s rule on one stored entry: it says live, and its ticket is still open and yellow. */
function isLiveCoPilot(deck, entry) {
  const ticket = deck.items.find((item) => item.id === entry.ticket && item.kind === KIND_TICKET);
  return entry.live === true && Boolean(ticket) && isOpen(ticket) && stateOf(ticket) === 'yellow';
}

const isMap = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** The switch map and `repo`'s lanes in it, as stored (L21): a malformed map or entry reads as none. */
function switchesOf(deck, repo) {
  const switches = isMap(deck.switches) ? deck.switches : {};
  const lanes = isMap(switches[repoKey(repo)]) ? switches[repoKey(repo)] : {};
  return { switches, lanes };
}

/** The private helpers the other store modules share. */
export {
  KIND_SHAPE,
  addChat,
  addedOf,
  bylineOf,
  decksOf,
  detailOf,
  isLiveCoPilot,
  isMap,
  mintDeckNumber,
  newItemId,
  readDeck,
  refuseCredentials,
  refuseOverOpenQuestions,
  refuseUnmerged,
  releaseIn,
  requireRepoPath,
  requireText,
  runsOf,
  seqOf,
  storedCoPilot,
  stringsIn,
  switchesOf,
  touchRuns,
  wordsOf,
  writeDeck,
};
