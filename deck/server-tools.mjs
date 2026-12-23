/**
 * The deck server's tool layer (feature audit-f1-f7, spec 13, ADR 0113): `callTool`,
 * `runTool` and their argument readers, as the deck performs each tool. Moved out of
 * `deck/server.mjs` whole and in order; `deck/server.mjs` re-exports `callTool`, and
 * `deck/server-routes.mjs` imports `runTool`, `readLimit` and `WRITING_TOOLS` from here.
 */

import fs from 'node:fs';
import path from 'node:path';

import { holdWait, noteActive, noteGrant } from './agents.mjs';
import { chainNext, isSuperseded } from './chain.mjs';
import { cleanOnPilot, cleanRefusal } from './gate2-base.mjs';
import { checksRefusal } from './gate2-checks.mjs';
import { landerWait, noteLanderWrite } from './lander.mjs';
import { startLanding } from './landing.mjs';
import { LAND_AGAIN, LANDING_KINDS } from './landing-replies.mjs';
import { postedStep } from './posted-step.mjs';
import { startPrWrite } from './pr-writes.mjs';
import { pruneStageOf, startRunPrune } from './run-prune.mjs';
import {
  KIND_CREW_HANDOFF, KIND_GATE1, KIND_GATE2, KIND_HANDOFF, KIND_TICKET, KIND_WALKTHROUGH, OWNER_KINDS, SIGN_OFF, authorKind, isChainHandoff, isGate, isOpen, isRecord, liveTicketOf, messagesOf, ownerOf, stateOf, waiterKind,
} from './items.mjs';
import { postFilled } from './closing-report.mjs';
import { closeCrewHandoffs } from './crew-settle.mjs';
import { assertOnPilotTip, assertTested, assertVerdicts } from './lineage.mjs';
import { withFiles } from './media-attach.mjs';
import { openWindow, selectItems, withMediaLines } from './read.mjs';
import { loopDelayMax, noteToolTime } from './slow-read.mjs';
import { laneOf, lanesOf } from './lanes.mjs';
import { MAX_FRICTION, RunRefusal, repoKey, repoOf, sameRepo } from './runs.mjs';
import { CHANGED_FOR_WAITER, announceChange, changes, fallbackFor, handOff, waitForReplies } from './server-wait.mjs';

/** `fn` on every change a parked wait hears; the answer unsubscribes it (the lander's wait). */
const onWaiterChange = (fn) => (changes.on(CHANGED_FOR_WAITER, fn), () => changes.off(CHANGED_FOR_WAITER, fn));
import {
  DeckRefusal, addPilotMessage, coPilotFor, currentSeq, deckLanes, listItems, listStoredRuns, markDelivered, mergeTicket, moveTicket, needTicket,
  ownerFilter, parkedTicketOf, parkTicket, pivotTicket, recordFor, recordForTicket, recordVerdicts, refusePoster, repliesSince, resolveItem,
  setCoPilot, setQaComment, setSlices, takeTicket,
} from './store.mjs';
import { SHA, driftLine, fileAt, neverGranted, numberedSections, planChanges, planDrift } from './recut.mjs';
import { noteDeck } from './store-items.mjs';
import { recutTicket, replanTicket } from './store-tickets.mjs';
import { DEFAULT_WAIT_MS, MAX_POLL_MS, MAX_READ_ITEMS, MAX_READ_LIMIT, deckUrl } from './tools.mjs';
import { EVENT } from '../hooks/lib/deck-events.js';
import { step } from '../hooks/lib/wrapper-log.js';

// --- the tools, as the deck performs them ----------------------------------
//
// What they are is `deck/tools.mjs`, which the stdio client reads without
// reaching the store (L3); this half is what happens when one is called.

const asText = (text) => ({ content: [{ type: 'text', text }] });

/** A grant's `, replaced <from>` when a switch took the lane from a live holder, with its one deck.log line (never-stuck spec 18). */
function replacedClause(id, entry) {
  if (!entry?.replaced) return '';
  console.error(`[deck] co-pilot ${entry.replaced} -> ${id}`);
  return `, replaced ${entry.replaced}`;
}
/** A co-pilot `granted` or `released` on a ticket, as a crew hand-off's step (crew-handoff-trace spec 1), after the store took it. */
const coPilotStep = (name, ticket) => step({ step: name, kind: KIND_CREW_HANDOFF, ticket });
/** The `why` of a re-cut the pilot asks for by hand; the deck's own drift checks name theirs (never-stuck S2, S3). */
const RECUT_BY_PILOT = 'sent back to planning by the pilot';

/**
 * A read's `limit`: 20 when not asked, refused outside 1..100. The pilot's open read is clamped to 20 and
 * says so in `capped`, never refused (reports-out-of-start spec 4, L4): its start reads no wider.
 */
function readLimit(args, reader, open) {
  const asked = args?.limit;
  if (asked === undefined) return { limit: MAX_READ_ITEMS };
  if (!Number.isInteger(asked) || asked < 1 || asked > MAX_READ_LIMIT) {
    throw new DeckRefusal(`limit must be a whole number between 1 and ${MAX_READ_LIMIT}`);
  }
  if (reader === 'pilot' && open && asked > MAX_READ_ITEMS) return { limit: MAX_READ_ITEMS, capped: { asked, limit: MAX_READ_ITEMS } };
  return { limit: asked };
}

/**
 * How long *this request* parks, which is not how long the wait it belongs to runs for.
 * A wait for a human is many of these end to end (`deck/client.mjs`), and the cap here
 * is the one that keeps a socket from being held open past what `fetch` will tolerate —
 * so the refusal names `MAX_POLL_MS` even though the tool's own schema allows hours.
 */
function waitTimeout(args) {
  const asked = args?.timeout;
  if (asked === undefined) return DEFAULT_WAIT_MS;
  if (!Number.isInteger(asked) || asked < 1 || asked > MAX_POLL_MS) {
    throw new DeckRefusal(
      `timeout must be a whole number of milliseconds up to ${MAX_POLL_MS} on one request`,
    );
  }
  return asked;
}

/**
 * Which run's items are wanted, or null for the whole deck. Absent is the old
 * behaviour and stays it; present and unusable is a refusal rather than a
 * silent read of everything, because a caller that asked for one run and was
 * handed the machine would draw exactly the wrong conclusion from it.
 */
function readRepo(args) {
  const asked = args?.repo;
  if (asked === undefined) return null;
  if (typeof asked !== 'string' || asked.trim() === '') {
    throw new DeckRefusal('repo must be the path of the repository whose items you want');
  }
  return asked;
}

/**
 * Whether a reply belongs to the run that asked for it. The repository comes back on the
 * reply, so the join is the same one `hooks/inbox-alert.js` makes on the same question —
 * including its one indulgence: a reply on an item written before the client stamped a
 * repository belongs to whoever is waiting, because refusing it to every run would lose
 * it altogether.
 */
function forRun(reply, repo, keyOf = repoKey) {
  const theirs = reply?.repo;
  if (typeof theirs !== 'string' || theirs.trim() === '') return true;
  return sameRepo(theirs, repo, keyOf);
}

/**
 * Which replies a wait hears by where they were posted: its repository's, or every one when it names none. A page of
 * thousands of replies names a few dozen repositories, and a gone worktree's key asks the disk on every call, so each
 * path is keyed once per synchronous pass, as `ownerFilter` reads once per pass (deck-ui-keyboard-speed S7).
 */
const waiterFilter = (repo) => {
  let keys = null;
  const keyOf = (dir) => {
    if (keys === null) {
      keys = new Map();
      queueMicrotask(() => (keys = null));
    }
    if (!keys.has(dir)) keys.set(dir, repoKey(dir));
    return keys.get(dir);
  };
  return (reply) => repo === null || forRun(reply, repo, keyOf);
};

/** A boolean argument, false when absent; anything else is a refusal. */
function readFlag(args, name) {
  const asked = args?.[name];
  if (asked === undefined) return false;
  if (typeof asked !== 'boolean') throw new DeckRefusal(`${name} must be true or false`);
  return asked;
}

/** A read's window (session-row L9): a nonzero whole number or "all", undefined for the default. */
function readMessages(args) {
  const asked = args?.messages;
  if (asked === undefined || asked === 'all' || (Number.isSafeInteger(asked) && asked !== 0)) return asked;
  throw new DeckRefusal('messages must be a nonzero whole number (last N, first -N) or "all"');
}

/** The one thread a wait narrows to (crew-waits L4), or null for every thread it hears. */
function readItem(args) {
  const asked = args?.item;
  if (asked === undefined) return null;
  if (typeof asked !== 'string' || asked.trim() === '') throw new DeckRefusal('item must be an item id');
  return asked;
}

/**
 * Whether a reply is still `kind`'s to take (crew-waits L3, ADR 0061): exactly what the
 * hand-off would write for it (`markDelivered`), never delivered and on an open thread, or
 * the walkthrough's Sign off not yet handed to its second kind. Whether the thread is open
 * comes on the row `repliesSince` returns, so this reads nothing.
 */
function untakenBy(kind) {
  return (reply) => {
    // A taken default closes its question in the same write, and is still its owner's to take (never-stuck spec 10).
    if (!reply.deliveredAt) return reply.open === true || reply.default === true;
    return reply.text === SIGN_OFF && typeof reply.deliveredTo === 'string' && reply.deliveredTo !== kind;
  };
}

/**
 * Which run a status belongs to. The agent never sees this and never sends it: the
 * stdio client puts its session's own run id on the call, the way it puts the cursor
 * on `deck_wait`, so a table can only be replaced by the session that registered it.
 */
function statusRun(args) {
  const run = args?.run;
  if (typeof run !== 'string' || run.trim() === '') {
    throw new DeckRefusal(
      'this session is not on the deck, so it has no run to put a status table against',
    );
  }
  return run;
}

/**
 * Whether the daemon may write into `dir`: an absolute checkout of the very repository
 * the run registered from. The daemon writes nowhere else a caller names, so a loopback
 * caller cannot plant a run.json in some other repository for `pilot integrate` to push.
 */
function isWorktree(dir, runRepo) {
  const mine = path.isAbsolute(dir) ? repoOf(dir) : null;
  return mine !== null && typeof runRepo === 'string' && sameRepo(mine, repoOf(runRepo) ?? runRepo);
}

const runOf = (id) => listStoredRuns().find((run) => run.id === id);
const repoOfRun = (id) => runOf(id)?.repo;

/**
 * Write the record into the feature worktree as `docs/design/<slug>/run.json`, in
 * exactly the stored bytes (L20) less `qaComment` and `principles.report`, so the mirror is a copy and never a
 * re-serialisation; `pilot integrate` commits it, and QA's PR comment is GitHub's text, never the
 * repository's (deck-writes-github spec 3). The principles report is not in run.json but beside it,
 * as `principles.md` under a header, when the pass ran (fundamentalist-evidence L5). Says what
 * happened, in a clause for the answer.
 */
function mirrorRecord(record, runRepo) {
  if (record?.worktree === undefined) return 'no worktree, so run.json not written';
  if (!isWorktree(record.worktree, runRepo)) return 'run.json not written: the recorded worktree is gone';
  const dir = path.join(record.worktree, 'docs', 'design', record.slug);
  const { qaComment, ...mirrored } = record;
  let report;
  if (mirrored.principles !== undefined) {
    ({ report, ...mirrored.principles } = mirrored.principles);
  }
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'run.json'), `${JSON.stringify(mirrored, null, 2)}\n`);
  if (mirrored.principles?.ran !== true) {
    // A later {ran: false} leaves no earlier pass's report standing beside it.
    fs.rmSync(path.join(dir, 'principles.md'), { force: true });
    return 'run.json written';
  }
  fs.writeFileSync(path.join(dir, 'principles.md'), `# Principles review of ${record.slug} at ${mirrored.principles.at}\n\n${report}\n`);
  return 'run.json and principles.md written';
}

/**
 * Refuses a gate2 whose `sha` does not merge clean onto pilot (lander spec 3; L6), in the
 * item's `repo` as fetched, so the press meets no conflict; origin/<default> is not asked
 * (one-integration-line spec 1). A `repo` that is not a git checkout is not checked, as a
 * gate1's lineage is not; nor is a missing `sha`, which `postItem` refuses.
 */
function assertCleanOnPilot(repo, sha) {
  // A missing sha is the store's refusal to give, in its own words.
  if (typeof sha !== 'string' || typeof repo !== 'string' || !path.isAbsolute(repo) || repoOf(repo) === null) return;
  const clean = cleanOnPilot(repo, sha);
  if (!clean.ok) throw new DeckRefusal(cleanRefusal(sha, clean));
}

/**
 * QA's `comment` becomes a public PR comment (deck-writes-github spec 3), so a walkthrough or gate2 carries one only
 * from QA, naming an open ticket of the poster's own repository or a worktree of it. Another kind is the store's to refuse.
 */
function refuseComment(args) {
  if (args?.comment === undefined || (args.kind !== KIND_WALKTHROUGH && args.kind !== KIND_GATE2)) return;
  if (authorKind(args.author) !== 'qa') throw new DeckRefusal(`a comment is QA's to post, not ${authorKind(args.author)}'s`);
  const ticket = listItems().find((item) => item.id === args.ticket && item.kind === KIND_TICKET && typeof item.repo === 'string');
  const ours = ticket !== undefined && typeof args.repo === 'string' && (sameRepo(ticket.repo, args.repo) || isWorktree(args.repo, ticket.repo));
  if (!ours || !isOpen(ticket)) throw new DeckRefusal('a comment names an open ticket of this repository');
}

/** The id of a thread, as the tool that names one is given it. */
function threadId(args) {
  const id = args?.id;
  if (typeof id !== 'string' || id.trim() === '') {
    throw new DeckRefusal('id must be the item id deck_post gave you');
  }
  return id;
}

/** The sha a replan diffs from: the re-cut mark's, else the signed plan's own. */
const replanFrom = (ticket) => ticket?.recut?.from ?? ticket?.plan?.sha;

/** The signed sections of architecture.md (recut-decision A1, overturned): §2 spec, §5 locked decisions, §8 slices. */
const SIGNED = ['2', '5', '8'];

/**
 * `deck_ticket replan` (recut-decision L4, A1 overturned): a re-cut or signed yellow ticket moves its plan to `sha`
 * when §2, §5 and §8 of its architecture.md read the same there as at `replanFrom` (L5); any other edit under
 * `docs/design/<slug>/` passes and is named on the ticket line. A signed-section change, a section missing, or a sha
 * git cannot read is refused, so the plan takes a gate1.
 */
async function replanned(id, sha, mover) {
  const ticket = listItems().find((item) => item.id === id && item.kind === KIND_TICKET);
  const from = replanFrom(ticket);
  if (typeof from !== 'string' || typeof ticket.repo !== 'string' || typeof ticket.plan?.artefact !== 'string') {
    throw new DeckRefusal(`${id} carries no re-cut mark or signed plan; only a re-cut or signed ticket is replanned, any other takes a gate1`);
  }
  if (typeof sha !== 'string' || !SHA.test(sha)) throw new DeckRefusal('a replan names the new plan commit as its sha');
  const gate1 = `${ticket.recut ? '' : 'deck_ticket recut, then '}post a gate1 with a \`Changed since ${from.slice(0, 7)}:\` line`;
  // Only a plan whose artefact sits at the top of `docs/design/<slug>/` names the dir to diff; any other is never proven unchanged (L5).
  const artefact = ticket.plan.artefact.replaceAll('\\', '/');
  const slug = /^docs\/design\/([^/]+)\/[^/]+$/.exec(artefact)?.[1];
  if (slug === undefined) throw new DeckRefusal(`replan ${id}: its plan's artefact ${ticket.plan.artefact} is not in docs/design/<slug>/; ${gate1}`);
  const changed = await planChanges(ticket.repo, from, sha, slug);
  if (changed === null) throw new DeckRefusal(`replan ${id}: ${from.slice(0, 7)} or ${sha} cannot be read in ${ticket.repo}, so the plan is never proven unchanged; ${gate1}`);
  const [before, after] = await Promise.all([from, sha].map((at) => fileAt(ticket.repo, at, artefact)));
  // A missing or twice-headed §2, §5 or §8 at either sha is never proven unchanged (L5): numberedSections maps it to null.
  const [was, now] = [before, after].map((text) => (text === null ? null : numberedSections(text)));
  if (![was, now].every((sections) => sections !== null && SIGNED.every((n) => typeof sections.get(n) === 'string'))) {
    throw new DeckRefusal(`replan ${id}: ${artefact} lacks §2, §5 or §8 at ${from.slice(0, 7)} or ${sha.slice(0, 7)}, so the plan is never proven unchanged; ${gate1}`);
  }
  const moved = SIGNED.filter((n) => was.get(n) !== now.get(n)).map((n) => `§${n}`);
  if (moved.length > 0) throw new DeckRefusal(`replan ${id}: ${moved.join(', ')} changed since ${from.slice(0, 7)}; ${gate1}`);
  // The diff proved the plan unchanged since `from`; a re-cut or replan written while git ran moved it, so it proves nothing.
  if (replanFrom(listItems().find((item) => item.id === id)) !== from) throw new DeckRefusal(`replan ${id}: it was re-cut again while its plan was read; replan it again`);
  const reworded = [...changed.filter((file) => file !== artefact), ...(changed.includes(artefact) ? rewordedSections(was, now, artefact) : [])];
  replanTicket(id, sha);
  noteDeck(id, EVENT.replanned, `Replanned at ${sha.slice(0, 7)} by ${mover}: ${reworded.length === 0 ? 'unchanged' : `reworded ${reworded.join(', ')}`}`);
  return asText(`Replanned ${id} at ${sha.slice(0, 7)}: signed plan kept${reworded.length === 0 ? '' : `; reworded ${reworded.join(', ')}`}.`);
}

/** Each `§<n>` whose body differs between two section maps of the artefact, or the artefact itself when no section does. */
function rewordedSections(was, now, artefact) {
  const differs = [...new Set([...was.keys(), ...now.keys()])].filter((n) => was.get(n) !== now.get(n)).map((n) => `§${n}`);
  return differs.length > 0 ? differs : [artefact];
}

/**
 * Most of these are a question to the store and nothing more. `deck_read` is the one
 * exception: it hands the replies it is about to return over to `handOff`, which writes
 * once when that hand-off is new (D4), and announces its own change rather than through
 * `WRITING_TOOLS` below. Synchronous, so a refusal is thrown where the caller stands and
 * nothing is half-written behind it. `deps` is `startLanding`'s and `startPrWrite`'s seams, for the
 * tests, and `prWrite(ticket, repo)`, the deck write a gate1 post and a status of its ticket start (spec 2).
 * `lineageTimeout` is a gate1's lineage and verdict deadline in ms, for the tests; unset, the deck's live 5 s
 * (lineage-slow-git L1). `ledgerHome` is the home whose test ledger a gate1's test check reads, for the tests; unset, the user's.
 */
export function callTool(name, args, deps = {}) {
  const result = storeTool(name, args, deps);
  try {
    noteLanderWrite(name, args, deps);
  } catch (err) {
    // The write stands: a refusal here would have the lander retry a reply or report the store already took.
    console.error('[deck] a lander move was not stamped:', err.message);
  }
  return result;
}

function storeTool(name, args, deps) {
  const {
    prWrite = (ticket, repo) => startPrWrite(ticket, repo, deps),
    runPrune = (ticket, repo, slug, stage) => startRunPrune(ticket, repo, slug, stage, deps),
    lineageTimeout,
    ledgerHome,
    ...land
  } = deps;
  if (name === 'deck_post') {
    // `repo` is the caller's own directory, stamped by the stdio client; a ticket may be
    // filed under a worktree of it and nowhere else (run-chaining S6).
    const dir = args?.kind === KIND_TICKET ? args.dir : undefined;
    if (dir !== undefined && !(typeof dir === 'string' && isWorktree(dir, args?.repo))) {
      throw new DeckRefusal('dir must be the absolute path of a worktree of this repository');
    }
    // A gate's poster is refused before its lineage or base runs git (three-lanes spec 14).
    refusePoster(args?.kind, args?.author);
    refuseComment(args);
    if (args?.kind === KIND_GATE1) {
      // The record is read off the gate's own ticket, in its own repository, whoever posts it (architect-runs-red A1).
      const ticket = listItems().find((item) => item.id === args.ticket && item.kind === KIND_TICKET && sameRepo(item.repo, args.repo));
      // Its run base, when the record names one, is the ref the design branch is cut from (audit-f14 S2).
      const base = ticket ? recordForTicket(args.repo, ticket.id).record?.base : undefined;
      assertOnPilotTip(args.repo, args.branch, { base, timeout: lineageTimeout });
      assertVerdicts(args.repo, args, { record: ticket?.verdicts, timeout: lineageTimeout });
      assertTested(args.repo, args.sha, { base, home: ledgerHome, timeout: lineageTimeout });
    }
    if (args?.kind === KIND_GATE2) {
      assertCleanOnPilot(args.repo, args.sha);
      const unchecked = checksRefusal(args.repo, args.sha, args.checks);
      if (unchecked !== null) throw new DeckRefusal(unchecked);
    }
    // Neither the run, a `subdeck` nor the guard's `tokens` argument is stored on the item: a caller stamps nothing.
    const { run, subdeck: _subdeck, tokens, ...fields } = args ?? {};
    // Whether this post is the concluding move is read off the ticket's state either side of it (yellow-never-idle spec 2).
    const stateOfNamed = () => {
      const named = listItems().find((each) => each.id === fields.ticket && each.kind === KIND_TICKET);
      return named ? stateOf(named) : undefined;
    };
    const before = fields.kind === KIND_WALKTHROUGH || fields.kind === KIND_GATE2 ? stateOfNamed() : undefined;
    // The lander's bodiless report is filled from the run record (lander S15).
    const item = postFilled(fields);
    // The deck sees a hand-off posted, so the deck writes its trace row (crew-handoff-trace L1), with its token figure (handoff-rate L4).
    postedStep(item, { tokens, session: runOf(run)?.session });
    const concluded = before === 'yellow' && stateOfNamed() === 'green' ? ` ${item.ticket} is now green (concluding); the yellow lane is free.` : '';
    // A gate1 opens the feature PR, by a deck write the poster never waits on (spec 2, L1).
    if (item.kind === KIND_GATE1) prWrite(item.ticket, item.repo);
    // QA's comment goes to its ticket's record, the newest text winning, and the same write carries it to the PR (spec 3, A5).
    const commented = typeof item.comment === 'string' ? setQaComment(item.ticket, item.comment) : null;
    if (commented !== null) prWrite(item.ticket, commented);
    // In yellow (thread-types-phase L12): the item stays open for a later answer, and the
    // caller goes on with its own default now rather than waiting for one.
    if (item.away) {
      return asText(
        `the user is away (implementing): go with ${JSON.stringify(item.recommended)}, record it as assumed, ` +
          `and revise if they answer on ${deckUrl()}/thread/${item.id}`,
      );
    }
    // A ticket is agreed work stored for later, not an argument (run-chaining L2, QA F4):
    // nobody answers it, so the ordinary "the human answers it ... deck_resolve" is
    // false for one and must not be said of it.
    if (item.kind === KIND_TICKET) {
      return asText(
        `Stored ${item.id} for this directory. It starts itself once it is the head ticket, ` +
          'after a clean finish here — do not deck_resolve it.',
      );
    }
    // A gate closes only on the user's Sign off press (merge-first L12): never told to resolve it.
    const close =
      isGate(item.kind)
        ? 'it passes only on their Sign off press: deck_resolve closes it after that, never before.'
        : 'you close it with deck_resolve.';
    return asText(
      `Posted ${item.id} to the deck. The human answers it at ${deckUrl()}/thread/${item.id}. ` +
        `They reply, you may push back with deck_reply, and ${close}${concluded}`,
    );
  }
  if (name === 'deck_read') {
    const onlyOpen = readFlag(args, 'open');
    const repo = readRepo(args);
    const reader = waiterKind(args?.author);
    // A read by id returns one thread, so its limit is moot and never capped.
    const { limit, capped } = readLimit(args, reader, onlyOpen && args?.id === undefined);
    const id = args?.id;
    const brief = readFlag(args, 'brief');
    const messages = readMessages(args);
    // The pilot reading its run takes what the owner fallback has for it first (ADR 0045),
    // so the thread is shown as its own and the reply handed over below, with the note.
    // Not on a read of one thread, nor a brief one: what it claimed would never be shown.
    const notes = new Map(
      (reader === 'pilot' && repo !== null && id === undefined && !brief ? fallbackFor(repo).claim() : []).map((reply) => [
        reply.itemId,
        reply.fallback,
      ]),
    );
    // Named or not, `total` counts what was asked about: the deck keeps every
    // item for ever (L14), so a run asking about itself must not be told how
    // much of the machine it is sharing the deck with.
    const items = repo === null
      ? listItems()
      : listItems().filter((item) => sameRepo(item?.repo, repo));
    const newest = selectItems(items, { id, open: onlyOpen, limit, brief, messages });
    // A capped open read names the open threads it did not return (resume-handed-needs spec 5).
    const leftOut = onlyOpen && id === undefined ? openWindow(items, limit).leftOut : undefined;
    // A brief read shows no message, so it hands none over (spec 2): never more than the full read.
    if (brief) return asText(JSON.stringify({ url: deckUrl(), seq: currentSeq(), total: items.length, items: newest, ...(capped && { capped }), ...(leftOut && { leftOut }) }));
    // A thread this read just took is in its answer however old it is, or its note is never said.
    // It comes back whole, never windowed: the claim already recorded every reply it took as the
    // pilot's (`fallBack`), so a window would hide replies the store calls delivered.
    const shownIds = new Set(newest.map((item) => item.id));
    const taken = selectItems(items.filter((item) => notes.has(item.id) && !shownIds.has(item.id)), {
      open: onlyOpen,
      limit: Infinity,
    });
    // A thread it took is shown, so it is not also left out (resume-handed-needs spec 5).
    const shownLeftOut = taken.length && leftOut ? openWindow(items, limit, new Set(taken.map((item) => item.id))).leftOut : leftOut;
    const whole = new Map(items.filter((item) => notes.has(item.id)).map((item) => [item.id, item]));
    const handed = [...taken, ...newest]
      .map((item) => (whole.has(item.id) ? withMediaLines(whole.get(item.id)) : item))
      // A record's stored user reply is read on its page and handed to no pilot (report-record L3).
      .map((item) => (isRecord(item) ? { ...item, replies: messagesOf(item).filter((message) => message.from !== 'user') } : item))
      .map((item) => ({ ...item, owner: ownerOf(item), ...(notes.has(item.id) && { fallback: notes.get(item.id) }) }));
    // Every reply on an item this call returns has been handed over with it, so this is
    // the second of the deck's two hand-off paths (D4) and not only `deck_wait`: a
    // session that reads the deck rather than parking on it has the answer just the same.
    // Only when the call named the run, though: a read of the whole deck is every run on
    // the machine, and marking another run's reply "the pilot has it" would tell the user
    // a session has words that nothing of theirs ever read. And only on the threads the
    // reader's kind owns (ADR 0041): the rest are shown, never handed over. And only the
    // messages the read returned (session-row L5): one windowed out waits for `deck_wait`.
    if (repo !== null && reader !== null) {
      handOff(handed.filter((item) => item.owner === reader).flatMap(messagesOf), reader);
    }
    return asText(
      JSON.stringify(
        { url: deckUrl(), seq: currentSeq(), total: items.length, items: handed, ...(capped && { capped }), ...(shownLeftOut && { leftOut: shownLeftOut }) },
        null,
        2,
      ),
    );
  }
  if (name === 'deck_reply') {
    const item = addPilotMessage(threadId(args), args?.text, args?.author, args?.to, args?.promise, args?.files);
    // The store took the pilot's or the lander's Land again (spec 5, L5; lander L2): land's fixed argv, nothing from the
    // reply. Only theirs, which the store applies or refuses; another author's same words are a plain message and start nothing.
    const mayLand = args.author === undefined || LANDING_KINDS.includes(authorKind(args.author));
    if (item.kind === KIND_GATE2 && mayLand && args.to === undefined && LAND_AGAIN.test(args.text)) startLanding(item.id, { announce: announceChange, ...land });
    return asText(`Said it on ${item.id}. The human sees it at ${deckUrl()}/thread/${item.id}`);
  }
  if (name === 'deck_resolve') {
    const item = resolveItem(threadId(args), args?.resolution, args?.author);
    if (item.kind === KIND_HANDOFF || item.kind === KIND_CREW_HANDOFF) step({ step: 'resolved', kind: item.kind, item: item.id, ticket: item.ticket });
    return asText(`Closed ${item.id}: ${item.resolution}`);
  }
  if (name === 'deck_status') {
    // L7: every table writes the run record, so a call without its key is refused.
    if (args?.slug === undefined) throw new DeckRefusal("slug is required: the feature's slug, which keys the run record");
    // The architect's table is `ticket`, `slices` and `feature`; what moves a ticket on is the pilot's, refused on the hook's stamp.
    if (args?.author !== undefined && authorKind(args.author) === 'architect') {
      const barred = ['finished', 'next', 'qa', 'worktree'].filter((field) => args[field] !== undefined);
      if (barred.length > 0) throw new DeckRefusal(`deck_status from the architect carries ticket, slices and feature only, not ${barred.join(', ')}`);
    }
    // A strike takes a step off the user's thread, so it is the pilot's alone (fewest-user-steps L3), refused on the hook's stamp.
    if (args?.strike !== undefined && args?.author !== undefined && authorKind(args.author) !== 'pilot') throw new DeckRefusal(`a strike is the pilot's, not ${authorKind(args.author)}'s`);
    // The deck this run is in, by the number the human reads on its tab, so an agent
    // can say which deck it means and be understood: "S2 in D4" (spec 10).
    // Checked before anything is stored: a worktree the daemon cannot write into is the
    // caller's mistake, refused like every other bad cell.
    const named = args?.worktree;
    if (named !== undefined && !(typeof named === 'string' && isWorktree(named, repoOfRun(args?.run)))) {
      throw new DeckRefusal("worktree must be the absolute path of a worktree of this run's repository");
    }
    // QA's worktree is resumed in by the pilot (ticket-states spec 19), so it is held to the same rule.
    const qaTree = args?.qa?.worktree;
    if (typeof qaTree === 'string' && !isWorktree(qaTree, repoOfRun(args?.run))) {
      throw new DeckRefusal("qa.worktree must be the absolute path of a worktree of this run's repository");
    }
    let saved;
    try {
      saved = setSlices(statusRun(args), args?.slices, args?.feature, {
        slug: args?.slug,
        ticket: args?.ticket,
        branch: args?.branch,
        base: args?.base,
        worktree: named,
        qa: args?.qa,
        artefact: args?.artefact,
        findings: args?.findings,
        principles: args?.principles,
        friction: args?.friction,
        trailers: args?.trailers,
        agents: args?.agents,
        report: args?.report,
        step: args?.step,
        strike: args?.strike,
        next: args?.next,
        finished: args?.finished,
      });
    } catch (err) {
      // The clean-finish refusal is thrown as the record is merged, past the store's own catch:
      // it is the caller's mistake all the same, so it comes back refused, not as a daemon error.
      if (err instanceof RunRefusal) throw new DeckRefusal(err.message);
      throw err;
    }
    const { deckNumber, slices, record } = saved;
    // A finish hands the directory's next ticket to the session after this one (L3); which
    // finishes do is the chain's to say.
    const runRepo = repoOfRun(args?.run);
    const chained = args?.finished !== undefined && typeof runRepo === 'string' ? chainNext(runRepo, { session: runOf(args?.run)?.session }) : null;
    // Every status of a ticket with a gate1 rewrites its feature PR from the record just saved (spec 2).
    const gate1 = record?.ticket === undefined ? undefined : listItems().find((item) => item.kind === KIND_GATE1 && item.ticket === record.ticket);
    if (gate1) prWrite(gate1.ticket, gate1.repo);
    // Gate 1 signed or the run abandoned: a detached child prunes the run's trees, no git in this request (A4).
    const stage = pruneStageOf(args?.finished);
    if (stage !== null && typeof runRepo === 'string') runPrune(record?.ticket, runRepo, record?.slug, stage);
    // One line, never the record (spec 22.2): the answer is paid in the pilot's context
    // on every call, and the record is on disk for anything that needs it. A ticket taken
    // in place under the mark is named, so the same session knows it holds it (handoff-over-mark L2).
    const count = `${slices.length} slice${slices.length === 1 ? '' : 's'}`;
    // A chain hand-off is named so the finishing session's own client stamps it as posted, and its mod clears (handoff-mod L12, A6).
    const posted = chained?.handoff ? `; chained ${chained.handoff.id}` : '';
    const taken = chained?.handoff === null && chained.taken ? `; took ${chained.taken.join(' and ')} live here` : '';
    const trimmed = args?.friction !== undefined && record?.friction?.length === MAX_FRICTION ? `; friction keeps the newest ${MAX_FRICTION}` : '';
    return asText(`D${deckNumber}: ${count} saved; ${mirrorRecord(record, runRepo)}${trimmed}${taken}${posted}.`);
  }
  if (name === 'deck_ticket') {
    const id = threadId(args);
    // A ticket moves by the pilot's hand, but for the architect's merge step (three-lanes spec 14, L14):
    // refused on the hook's stamp, an unstamped call being the pilot's.
    const mover = args?.author === undefined ? 'pilot' : authorKind(args.author);
    if (mover !== 'pilot' && !(mover === 'architect' && (args?.action === 'merge' || args?.action === 'replan'))) {
      throw new DeckRefusal(`deck_ticket ${args?.action} is the pilot's${args?.action === 'replan' ? ' or the architect\'s' : ''}, not ${args.author}`);
    }
    // One replan covers a red re-cut and a yellow signed ticket: it passes when §2, §5 and §8 of architecture.md are
    // unchanged and names any other edit, with no press (recut-decision L4, L5).
    if (args?.action === 'replan') return replanned(id, args?.sha, mover);
    // Need and pivot are the pilot's two state writes (overview-one-ticket spec 15, 18; L7, L8).
    // The pilot reads both lanes on the line that moves one (idle-main-lane spec 5; yellow-lane spec 2), read only by the answers that say them.
    const both = () => {
      const lanes = lanesOf(listItems().find((item) => item.id === id).repo);
      return `${lanes.yellowClause}. ${lanes.stageClause}.`;
    };
    if (args?.action === 'need') return asText(`Needed ${id}: ${stateOf(needTicket(id))}. ${both()}`);
    // The pilot's re-cut sends a signed ticket back to planning (never-stuck spec 6, L7); a gate1 Sign off replaces its plan.
    if (args?.action === 'recut') return asText(`Re-cut ${id}: ${stateOf(recutTicket(id, RECUT_BY_PILOT))}, planning next. ${both()}`);
    // The main session's co-pilot on a yellow ticket, set and released (clear-waits-co-pilot spec 2, L8).
    // A ticket's first grant checks its plan against origin first (never-stuck spec 13, L2, L4): a drift is named in the
    // answer and on the ticket and the grant goes ahead, the plan kept (recut-decision spec 2); git that cannot answer
    // grants with the reason (L10).
    const granted = args?.action === 'co-pilot' ? listItems().find((item) => item.id === id && item.kind === KIND_TICKET) : undefined;
    // Only an open yellow ticket is checked; any other is refused by `setCoPilot` below without running git.
    if (neverGranted(granted) && isOpen(granted) && stateOf(granted) === 'yellow' && typeof granted.repo === 'string') {
      return planDrift(granted.repo, granted.plan).then((drift) => {
        const drifted = drift.state === 'gone' || drift.state === 'moved' ? driftLine(drift, 'first grant') : undefined;
        const entry = setCoPilot(id, true);
        noteGrant(granted.repo);
        coPilotStep('granted', id);
        if (drifted) noteDeck(id, EVENT.driftKept, drifted);
        return asText(`Co-pilot ${id}: live${replacedClause(id, entry)}${closeCrewHandoffs(id)}.${drifted ? ` drift: ${drifted}.` : ''}${drift.state === 'unchecked' ? ` drift unchecked: ${drift.reason}.` : ''} ${both()}`);
      });
    }
    if (args?.action === 'co-pilot' || args?.action === 'release') {
      const entry = setCoPilot(id, args.action === 'co-pilot');
      if (args.action === 'co-pilot') {
        noteGrant(granted.repo);
        coPilotStep('granted', id);
        return asText(`Co-pilot ${id}: live${replacedClause(id, entry)}${closeCrewHandoffs(id)}. ${both()}`);
      }
      // A release naming another ticket leaves the live one holding the /clear, so it never reads "released".
      if (entry?.ticket === id && !entry.live) {
        coPilotStep('released', id);
        return asText(`Co-pilot ${id}: released. ${both()}`);
      }
      return asText(`Co-pilot ${id}: ${entry?.live ? `not the live one; ${entry.ticket} is live` : 'no co-pilot is live here'}.`);
    }
    if (args?.action === 'pivot') {
      const { ticket, gate2 } = pivotTicket(id);
      return asText(`Pivoted ${id}: ${stateOf(ticket)}${gate2 ? `, gate2 ${gate2.id} superseded` : ''}.`);
    }
    // Take and park move the live pointer (ticket-states L4, L9); the phase follows it.
    if (args?.action === 'take') return asText(`Took ${id}: live in this directory, ${stateOf(takeTicket(id))}.`);
    if (args?.action === 'park') {
      const parked = parkTicket(id);
      // The other stage lane's ticket may still be live here (QA F2).
      const still = liveTicketOf(listItems(), parked.repo);
      return asText(`Parked ${id}: ${stateOf(parked)}${still ? `; ${still.id} is still live here` : ', and no ticket is live here'}.`);
    }
    // Merge folds a red ticket into the live red one (ticket-states spec 11, L15).
    if (args?.action === 'merge') {
      const { host } = mergeTicket(id, args?.author);
      return asText(`Merged ${id} into ${host.id}.`);
    }
    // The pilot's verdict record, which a gate1 on the ticket must match (architect-runs-red spec 4, L2).
    if (args?.action === 'verdicts') {
      const count = Object.keys(recordVerdicts(id, args?.verdicts).verdicts).length;
      return asText(`Recorded ${count} verdicts on ${id}.`);
    }
    // The tool's refusal names every action (QA F2); moveTicket's own names the page's two arrows.
    if (args?.action !== 'up' && args?.action !== 'down') throw new DeckRefusal(`a ticket moves up, down, take, park, merge, need, pivot, recut, replan, co-pilot, release or verdicts, not ${args?.action}`);
    // The arrow's own write (ticket-making L3): one store function, whichever hand moves it.
    const queue = moveTicket(id, args?.action);
    const place = queue.findIndex((item) => item.id === id) + 1;
    return asText(`Moved ${id} ${args.action}: ${place} of ${queue.length} in this directory's queue.`);
  }
  throw new DeckRefusal(`the deck has no tool named ${name}`);
}

/**
 * The tools that change the deck outright, announced here after every call. `deck_read`
 * and `deck_wait` write too — a hand-off, once — and announce themselves only when it
 * actually marked something: `deck_read` through `handOff`, every `deck_wait` through its
 * `take` inside `waitForReplies`. `deck_read` must NOT be added here, because that would
 * announce on every poll and defeat D5.
 */
const WRITING_TOOLS = new Set(['deck_post', 'deck_reply', 'deck_resolve', 'deck_status', 'deck_ticket']);

/** Ten hours with no word from the user on any item of a deck, and its pilot stops listening (spec 20). */
const IDLE_STOP_MS = 10 * 60 * 60 * 1000;

/**
 * Why the session waiting on its own run should stop listening, or null (independence
 * spec 20). Asked only when there is nothing of its own to hand over, so a stop never
 * swallows a reply. `finished` counts only when the record was written after this
 * session started: a new session in a directory whose last feature finished is a new
 * run, and its first `deck_status` has not happened yet. Ten hours are measured from
 * the newest user reply on the deck's items, or from the session's start if later.
 */
function stopReason(runId, ours, repo, since) {
  // Stored, not live: a run whose pid has gone must still stop.
  const run = listStoredRuns().find((candidate) => candidate.id === runId);
  if (!run) return null;
  if (repliesSince(since).replies.some(ours)) return null;
  const record = recordFor(repo);
  // A finish counts only for the session whose run wrote the record (A17).
  const own = record !== null && sameRepo(repo, run.repo);
  // A finish a resolved chain hand-off superseded is the last run's, not this session's (L5).
  const finished = own && record.finished && record.updatedAt >= run.startedAt && !isSuperseded(record, listItems(), repo);
  // A finish the deck wrote on one ticket's landing leaves a pilot that holds another lane listening (gate2-frees-lane spec 8).
  if (finished && !holdsALane(repo, run.startedAt)) return `the run is finished (${record.finished})`;
  const heard = listItems()
    .filter((item) => sameRepo(item.repo, repo))
    .flatMap(messagesOf)
    .filter((message) => message.from === 'user')
    .reduce((latest, message) => Math.max(latest, Date.parse(message.repliedAt) || 0), Date.parse(run.startedAt) || 0);
  return Date.now() - heard >= IDLE_STOP_MS ? 'no reply from the user in 10 hours' : null;
}

/**
 * Whether a lane of `repo` names a ticket in hand: a stage lane's held or switching ticket, or the live co-pilot's. A
 * ticket a chain hand-off of this run took is the next session's, the one `/clear` starts, so it never holds the
 * finishing one; a hand-off posted before the run started hands nothing on for it.
 */
function holdsALane(repo, startedAt) {
  const items = listItems();
  const handedOn = new Set(items.filter((item) => isChainHandoff(item, repo) && item.postedAt >= startedAt).map((item) => item.next));
  const switching = deckLanes().switches[repoKey(repo)];
  const stages = ['planning', 'concluding'].map((name) => laneOf(items, repo, name, { switching })).map((lane) => lane.ticket?.id ?? lane.pending);
  const coPilot = coPilotFor(repo);
  return [...stages, coPilot?.live === true ? coPilot.ticket : undefined].some((hand) => hand !== undefined && !handedOn.has(hand));
}

/**
 * The pilot waits parked now, per repository, each by the controller a release aborts (idle-listen S6, rebuilt after
 * QA): on Windows a background `pilot wait` stopped by TaskStop orphans its node, so the TaskStop hook asks for this.
 */
const stoppable = new Map();

function stoppableWait(repo) {
  const key = repoKey(repo);
  const controller = new AbortController();
  const waits = stoppable.get(key) ?? new Set();
  stoppable.set(key, waits.add(controller));
  const done = () => {
    waits.delete(controller);
    if (waits.size === 0 && stoppable.get(key) === waits) stoppable.delete(key);
  };
  return { signal: controller.signal, done };
}

/**
 * `POST /api/release-wait {repo}`: every pilot wait parked for `repo` is answered `stopped`, through the abort a
 * client hang-up uses, so a reply is taken in the same pass that answers it or left for the next wait. Logs nothing.
 */
function releaseWaits(body) {
  const repo = body?.repo;
  if (typeof repo !== 'string' || repo.trim() === '') throw new DeckRefusal('repo must be the path of the repository whose pilot wait was stopped');
  const parked = [...(stoppable.get(repoKey(repo)) ?? [])];
  for (const controller of parked) controller.abort();
  return { released: parked.length };
}

/** Every tool, including the one that parks. `signal` is the client hanging up. */
async function runTool(name, args, signal) {
  if (name === 'deck_read') {
    // A slow read leaves a line in deck.log (handoff-trace spec 5); the loop's max resets per read.
    const started = performance.now();
    try {
      return await callTool(name, args);
    } finally {
      noteToolTime(name, performance.now() - started, loopDelayMax());
    }
  }
  if (name !== 'deck_wait') return withFiles(name, args, (given) => callTool(name, given)); // an agent's `files` paths, copied in (deck-media S3)

  const timeoutMs = waitTimeout(args);
  const since = Number.isInteger(args?.since) ? args.since : 0;
  const repo = readRepo(args);
  // The lander owns no thread: its wait is its repository's due gate2s, their settles and its idle clock (standing-lander S4).
  if (authorKind(args?.author) === 'lander') {
    if (repo === null) throw new DeckRefusal("a lander's wait names its repository");
    return asText(JSON.stringify(await landerWait({ repo: repoOf(repo) ?? repo, since, timeoutMs, signal, subscribe: onWaiterChange }), null, 2));
  }
  // A run waits for its repository's answers, every thread of it (ADR 0039). The
  // cursor the wait hands back still counts the whole deck, so another run's reply is
  // read past rather than waited on again; and `deck/client.mjs` keeps polling on an
  // empty page, which is what a session that has been handed nothing of its own should do.
  // And of those, only the threads its kind owns (ADR 0041): the daemon decides who hears.
  const kind = waiterKind(args?.author);
  if (kind === null) {
    throw new DeckRefusal(`only ${OWNER_KINDS.slice(0, -1).join(', ')} and ${OWNER_KINDS.at(-1)} wait on the deck; this agent kind owns no thread`);
  }
  const owned = ownerFilter(kind);
  const untaken = readFlag(args, 'untaken');
  const only = readItem(args);
  const fresh = untaken ? untakenBy(kind) : () => true;
  const forWaiter = waiterFilter(repo);
  const heard = (reply) => forWaiter(reply) && (only === null || reply.itemId === only) && fresh(reply) && owned(reply);
  const stop = repo !== null && typeof args?.run === 'string' ? stopReason(args.run, heard, repo, since) : null;
  if (stop) return asText(`stop listening: ${stop}`);
  // A wait held is its kind at work (L6): held while parked and noted as it returns, so a
  // kind re-polling every `MAX_POLL_MS` is never quiet.
  const release = repo !== null ? holdWait(repo, kind) : () => {};
  const fallback = kind === 'pilot' && repo !== null ? fallbackFor(repo) : null;
  // The wait is the deck's plainest hand-off: these replies are on their way into a
  // session's context as this returns (D4). The pages and the other waits are told once
  // this pass is over, so no wait is woken half-way through one.
  const take = (replies) => {
    if (markDelivered(replies, kind)) queueMicrotask(() => announceChange('wait-delivered'));
  };
  const stopper = kind === 'pilot' && repo !== null ? stoppableWait(repo) : null;
  const ended = stopper === null ? signal : AbortSignal.any([signal, stopper.signal].filter(Boolean));
  let waited;
  try {
    waited = await waitForReplies({ since, timeoutMs, signal: ended, heard, take, untaken, fallback, parked: { kind, repo, item: only } });
  } finally {
    stopper?.done();
    release();
    if (repo !== null) noteActive({ cwd: repo, kind });
  }
  // A released wait says so beside nothing taken (S6): never a reply, never LET GO.
  if (stopper?.signal.aborted && waited.replies.length === 0) waited = { ...waited, stopped: true };
  // A reply on a parked green ticket's walkthrough names the ticket, whose record's qa refs say where to resume.
  const items = listItems();
  waited = { ...waited, replies: waited.replies.map((reply) => {
    const ticket = parkedTicketOf(items, reply);
    return ticket === undefined ? reply : { ...reply, ticket };
  }) };
  return asText(JSON.stringify(waited, null, 2));
}

export { WRITING_TOOLS, readLimit, releaseWaits, runTool };
