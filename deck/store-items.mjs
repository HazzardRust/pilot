/**
 * The deck's items: posting one, replies, the gates and resolving, reopening, dismissing
 * and closing (audit-f1-f7 S14, L9). Moved whole from `deck/store.mjs`, which re-exports
 * every public name; `mayWrite` is exported for the siblings that still need it.
 */

import {
  CLOSABLE_KINDS,
  CLOSED, CLOSED_BY_USER,
  ASSUME_DEFAULT, CLOSED_WITH,
  DISMISSED_BY_USER,
  HELPER_KINDS,
  KIND_CHAT,
  KIND_GATE1,
  KIND_GATE2,
  KIND_HANDOFF, HANDOFF_FAILED,
  KIND_QUESTION,
  KIND_REMINDER,
  KIND_REPORT,
  KIND_STEPS,
  KIND_TICKET,
  KIND_USER, KIND_WALKTHROUGH,
  SIGN_OFF, SILENT_KINDS,
  authorKind,
  chosenOf,
  isKnownKind,
  isBlocking,
  isGate,
  isChainHandoff,
  isOpen,
  isRecord,
  lastSaid,
  messagesOf,
  ownerOf,
  stateOf,
  waiterKind,
} from './items.mjs';
import { EVENT } from '../hooks/lib/deck-events.js';
import { LANDER_LINE } from '../scripts/merge-generated.mjs';
import { expectedSize } from '../scripts/plan-size.mjs';
import { sameRepo } from './runs.mjs';
import { defaultAgentAtPost, notePass, ownerRefusal, passRefusal } from './items-pass.mjs';
import { gateHolds } from './gate-holds.mjs';
import { keptWorktree, landingReply } from './landing-replies.mjs';
import { blockedShapeGaps, blockedStepFields, hasDefault, isBlockedTitle, isPilotClose, isVetoed, mayPilotClose, pilotCloseClaimed, questionLength } from './blocked-shape.mjs';
import { barGaps, proposalShapeGaps, questionShapeGaps } from './question-shape.mjs';
import { reportAskGaps } from './report-shape.mjs';
import { findingsOn } from './closing-report.mjs';
import { parseMediaUrl } from './media-store.mjs';
import { ticketShapeGaps } from './ticket-shape.mjs';
import { isReviewWalkthrough, unfencedGaps, walkthroughShapeGaps } from './walkthrough-shape.mjs';
import { placeSteps } from './step-shell.mjs';
import { concludeOn, deckLine, enterStage } from './store-stage.mjs';
import { resumeIn } from './stash.mjs';
import { baseGate1Gaps, namedWalkthroughGaps, ownBranchGaps, planAt, planVersionGaps, qaRowGaps, recutGate1Gaps, signingOf, sizeGate1Gaps, surfaceGate1Gaps, walkthroughPlanGaps } from './gate2-evidence.mjs';
import { MAX_QUESTION_CHARS, POSTABLE_KINDS, andList } from './tools.mjs';
import {
  DeckRefusal,
  KIND_SHAPE,
  bylineOf,
  detailOf,
  gate2Refusal,
  newItemId,
  readDeck,
  refuseCredentials,
  refuseOverOpenQuestions,
  refuseUnmerged, releaseIn,
  requireText,
  seqOf,
  touchRuns,
  wordsOf,
  writeDeck,
} from './store-core.mjs';
import { archivedItem } from './store-archive.mjs';
import { answeredBy } from './items-answer.mjs';
import { runFields } from './run-post.mjs';
import { claimForExplorer, doneOn, reportCloses } from './store-steps.mjs';
import { gate2Gaps, replacesGate } from './small.mjs';
import { followUpGaps } from './reminders.mjs';

/** Who may post a gate, by stamped kind (three-lanes spec 14, L14): the pilot or the architect posts planning's (architect-runs-red L4), and the pilot or QA concluding's. A kind absent here is anyone's; an unstamped call is the pilot's. */
const POSTERS = Object.freeze({ [KIND_GATE1]: Object.freeze(['pilot', 'architect']), [KIND_GATE2]: Object.freeze(['pilot', 'qa']) });

/** Refuses a gate whose stamped author is not among its posters; the tool calls it before a gate1's lineage runs git. */
export function refusePoster(kind, author) {
  const posters = Object.hasOwn(POSTERS, kind) ? POSTERS[kind] : null;
  if (posters && !posters.includes(writerKind(author))) throw new DeckRefusal(`a ${kind} is posted by ${andList(posters)}, not ${author}`);
}

/** Post one item to the deck. Returns the stored item. `reads` is what git already answered for a gate2 (`readGate`); what it lacks is read here. `within(deck, item)` runs just before the one write, on the deck it stores. `held` is a deck the caller just read, written here. */
export function postItem({ kind, title, body, author, longer, files = [], mediaOwner, defaultAgent, ...given }, reads, within, held) {
  requireText('kind', kind);
  if (!KIND_SHAPE.test(kind)) {
    throw new DeckRefusal(`kind must be a short name like question or walkthrough, not ${JSON.stringify(kind)}`);
  }
  // One chat per repository holds only if the registration is its one writer (L4).
  if (kind === KIND_CHAT) throw new DeckRefusal("kind chat is refused: the deck makes a repository's chat itself");
  if (kind === KIND_USER) throw new DeckRefusal('kind user is refused: only the user opens one, with Create');
  // Retired (thread-kinds spec 25, L15, ADR 0057); one stored before draws as an unknown kind.
  if (kind === 'spec') throw new DeckRefusal('kind spec is retired: the spec lives in the artefact §2 and is read at Gate 1');
  // The thread types are a closed list at post, never at read (L1, L3, ADR 0051).
  if (!POSTABLE_KINDS.includes(kind)) {
    throw new DeckRefusal(`kind must be one of ${andList(POSTABLE_KINDS)}, not ${JSON.stringify(kind)}`);
  }
  // A gate is posted by its stage's carrier only, read from the hook's stamp before the store is (three-lanes spec 14, L14).
  refusePoster(kind, author);
  requireText('title', title);
  requireText('body', body);
  ({ kind, title, body, author, longer, ...given } = runFields(blockedStepFields({ kind, title, body, author, longer, ...given }))); // a debt step loses Skip it (stuck-stash A2)
  // A question is read and answered on one screen (L7); the rest belongs in a file.
  if (kind === KIND_QUESTION && questionLength(title, body) > MAX_QUESTION_CHARS) {
    throw new DeckRefusal(
      `a question's body is at most ${MAX_QUESTION_CHARS} characters, one screen; ` +
        'put the rest in a file and name its path',
    );
  }
  // A ticket is posted in ticket-making's shape (crew-voice-rules spec 14, L12), refused before the store is read.
  const gaps = kind === KIND_TICKET ? ticketShapeGaps(body) : [];
  if (gaps.length > 0) throw new DeckRefusal(`a ticket's body is not in ticket-making's shape; missing: ${gaps.join(', ')}`);
  // A crew question's default says what research it rests on (bigger-jobs spec 8, A1, A7).
  const unresearched = kind === KIND_QUESTION ? questionShapeGaps(body, { recommended: given.recommended, author }) : [];
  if (unresearched.length > 0) {
    throw new DeckRefusal(
      `a question with a recommended default carries a Research: line (grilling, ADR 0119); missing: ${unresearched.join(', ')}`,
    );
  }
  // A proposal opens with its question, the decisions next, the table after (analyst-proposal-shape spec 4, A1); an analyst's shows a redesign beside each cheapest fix (analyst-redesign L3).
  const unasked = kind === KIND_QUESTION ? proposalShapeGaps(body, { proposal: given.proposal, author }) : [];
  if (unasked.length > 0) throw new DeckRefusal(`a proposal opens with its question, and an analyst's shows a redesign: ticket-making's The proposal; missing: ${unasked.join(', ')}`);
  // A stamped poster's blocking question names its costly class, or it is posted plain (blocking-bar spec 1, L2).
  const unbarred = barGaps(body, { kind, blocking: given.blocking, title, author });
  if (unbarred.length > 0) throw new DeckRefusal(`a blocking question states its bar; missing: ${unbarred.join(', ')}`);
  // A ticketed blocked step holds its gate2 only as a blocking item (A1), never upgraded silently; its title is the command, so the refusal echoes no field.
  const unflagged = blockedShapeGaps({ kind, title, ticket: given.ticket, blocking: given.blocking, recommended: given.recommended, body });
  if (unflagged.length > 0) throw new DeckRefusal(unflagged.join(', '));
  // A ticket given a `dir` is filed under that worktree's deck, not the poster's (S6).
  // A blank `longer` is no reason, so it counts as absent; a non-string is left for detailOf to refuse.
  const { dir, ...rest } = detailOf(kind, { ...given, longer: typeof longer === 'string' ? longer.trim() || undefined : longer }, isBlockedTitle(title));
  const detail = dir === undefined ? rest : kind === KIND_TICKET ? { ...rest, repo: dir } : { ...rest, dir };
  // Every plan says whether it has a surface (walkthrough-surface L1): read off the raw argument, since a false flag is not stored.
  if (kind === KIND_GATE1 && given.surface === undefined) {
    throw new DeckRefusal(`a gate1 of ${detail.sliceCount} slices names surface: true or false`);
  }
  refuseCredentials('this item', `${title}\n${body}\n${wordsOf(detail)}`);
  // A review walkthrough is a look, not a script, its address explained (walkthrough-taste L3, L5; fewest-user-steps A3, A4): after the credential check, so a secret is refused as one before a gap could name it. A wizard stage's body keeps its commands fenced, each fence naming its shell (spec 8, A9).
  const scripted = isReviewWalkthrough({ kind, slice: detail.slice, author }) ? walkthroughShapeGaps(detail.screens ?? [], body, detail.longer, detail.url) : kind === KIND_WALKTHROUGH ? unfencedGaps(body) : [];
  // Gaps with no step gap are the body's own refusal, not a script's.
  if (scripted.length > 0) throw new DeckRefusal(scripted[0].startsWith('step ') ? `a review walkthrough is a look, not a script; ${scripted.join('; ')}` : scripted.join('; '));
  // A closing report is a record and asks the user nothing (ADR 0148, L4); after the credential check, like the walkthrough's.
  if (isRecord({ kind })) refuseAsks([...reportAskGaps(title, [], 'title'), ...reportAskGaps(body, detail.screens)]);

  const item = {
    // An agent's files (deck-media S3): owned by the ticket, else by this item, whose id `withFiles` minted as `mediaOwner` (F4); one their url does not name is never an id.
    id: files.length && mediaOwner !== given.ticket && parseMediaUrl(files[0].url)?.owner === mediaOwner ? mediaOwner : newItemId(),
    kind,
    title,
    body,
    ...(files.length ? { files } : {}),
    ...placeSteps(kind, detail), // a command step names its dir; a shell left out is the daemon's platform's (spec 9, A3)
    // A gate1 keeps `surface: false` too, so its plan tells it from one signed before the flag (L2).
    ...(kind === KIND_GATE1 ? { surface: given.surface } : {}),
    ...bylineOf(author),
    // Whose replies these are (ADRs 0041, 0053): QA's and the teacher's own posts are theirs, the rest the pilot's (A1).
    owner: waiterKind(author) ?? 'pilot',
    postedAt: new Date().toISOString(),
    replies: [],
    // Posting a ticket makes it red (ticket-states spec 1, L3).
    ...(kind === KIND_TICKET ? { state: 'red' } : {}),
  };

  const deck = held ?? readDeck();
  item.defaultAgent = defaultAgentAtPost(item, defaultAgent, deck.items);
  refuseSecondAnalysis(deck.items, item);
  refuseOverOpenQuestions(deck, item);
  const ticket = ticketNamedBy(deck, item);
  if (kind === KIND_GATE1 && ticket) refuseUnmerged(deck.items, ticket);
  // QA's walkthrough on a plan marked with no surface is refused naming it (L3), a review one without a pair for each signed screen (picture-first spec 8); a walkthrough's ticket is optional. A re-cut's gate1 says what changed (never-stuck L5), a surface gate1 its look lines.
  const walked = kind === KIND_WALKTHROUGH ? deck.items.find((each) => each.id === item.ticket) : undefined;
  const unproven = kind === KIND_GATE2 ? [...namedWalkthroughGaps(deck.items, item), ...qaRowGaps(ticket, item, reads?.plan === undefined ? planAt : () => reads.plan), ...gate2Gaps(deck, ticket, item, reads), ...followUpGaps(body)] : kind === KIND_GATE1 ? [...planVersionGaps(item), ...recutGate1Gaps(ticket, body), ...surfaceGate1Gaps(item.surface, body, files), ...baseGate1Gaps(deck.records, ticket, body), ...sizeGate1Gaps(ticket, item)] : walkthroughPlanGaps(walked, item, author);
  if (unproven.length > 0) throw new DeckRefusal(unproven.join('; ')); // every gap at once, so one retry can fix them all
  // Posting a gate2, or a concluding walkthrough on its open yellow ticket here (yellow-never-idle L2, L3; never refused for a lane, L8), turns its ticket green, and posting the closing report closes and resolves it, in this same write (ticket-states spec 1, L3, A1); signing the gate2 moves nothing.
  if (kind === KIND_GATE2) concludeOn(deck, ticket);
  if (concludes(item, author) && walked?.kind === KIND_TICKET && stateOf(walked) === 'yellow' && sameRepo(walked.repo, item.repo)) concludeOn(deck, walked, item.id);
  if (kind === KIND_REPORT && ticket) reportCloses(deck, ticket, item); // left green while a steps thread is open (human-steps L2)
  // A hand-off supersedes its directory's older open one, closed in this same write so only one offers Handoff failed; a chain one stays, its failed press hands its tickets back.
  // A revised gate1 supersedes its ticket's older open one, so only the revised Gate 1 is open (gate1-over-plain-questions spec 5, A1).
  const superseded = kind === KIND_HANDOFF ? deck.items.filter((each) => each.kind === KIND_HANDOFF && isOpen(each) && sameRepo(each.repo, item.repo) && !isChainHandoff(each, item.repo))
    : ticket && replacesGate(kind, ticket) ? deck.items.filter((each) => each.kind === kind && isOpen(each) && each.ticket === ticket.id && sameRepo(each.repo, item.repo))
    : [];
  for (const older of superseded) Object.assign(older, { resolution: `superseded by ${item.id}`, resolvedAt: item.postedAt });
  deck.items.push(item);
  touchRuns(deck, item.repo);
  within?.(deck, item);
  writeDeck(deck);
  return item;
}

/** An analyst's state thread is a report it posts (debugging-workflow A4). */
const isAnalysis = (item) => item.kind === KIND_REPORT && item.author === 'problem-analyst';

/** One problem analysis open per deck, in any repository (debugging-workflow L10): a second is refused naming the open one. */
function refuseSecondAnalysis(items, item) {
  const open = isAnalysis(item) ? items.find((each) => isAnalysis(each) && isOpen(each)) : undefined;
  if (open) throw new DeckRefusal(`a problem analysis is already running: ${open.id} (${open.title}); one at a time`);
}

/** A walkthrough that concludes its ticket (yellow-never-idle L3): not blocking, posted by one of gate2's posters. */
const concludes = (walk, author) => walk.kind === KIND_WALKTHROUGH && walk.blocking !== true && POSTERS[KIND_GATE2].includes(writerKind(author));

/** The states a ticket may be in for each kind that names one (ticket-states spec 2, L6). */
const TICKET_STATES_FOR = {
  [KIND_GATE1]: ['red'],
  [KIND_GATE2]: ['yellow', 'green', 'small'],
  [KIND_REPORT]: ['green', 'small'],
  // A question names any open ticket, live or parked (spec 17, B4).
  [KIND_QUESTION]: ['red', 'yellow', 'green', 'small'],
};

/** The ticket an item names, when its kind names one; an item naming a ticket in another state is refused naming it. */
function ticketNamedBy(deck, item) {
  const states = TICKET_STATES_FOR[item.kind];
  if (!states || item.ticket === undefined) return undefined;
  const wanted = `a ${item.kind}'s ticket is an open ${states.join(' or ')} ticket, and ${item.ticket}`;
  const ticket = deck.items.find((candidate) => candidate.id === item.ticket);
  if (!ticket) throw new DeckRefusal(`${wanted} is on no item here`);
  if (ticket.kind !== KIND_TICKET) throw new DeckRefusal(`${wanted} is not a ticket: it is a ${ticket.kind}`);
  const state = stateOf(ticket);
  if (!states.includes(state)) throw new DeckRefusal(`${wanted} is ${state}`);
  if (item.kind === KIND_QUESTION) {
    // Another directory's ticket would hold back that directory's Sign off (security review, S14).
    if (!sameRepo(ticket.repo, item.repo)) throw new DeckRefusal(`${wanted} is in another directory`);
    return ticket;
  }
  // A gate is posted on the ticket in hand (ticket-states L9): the live one, never a parked one. A gate2 on a
  // yellow ticket is the exception: that ticket is the co-pilot's, never in the main slot (ADR 0087), and the post turns it green.
  // So is a green one its own walkthrough concluded (yellow-never-idle L2), in this gate2's repository: one post later.
  const coPilots = item.kind === KIND_GATE2 && (state === 'yellow' || state === 'small' || (state === 'green' && ticket.concludedBy !== undefined && sameRepo(ticket.repo, item.repo)));
  if (item.kind !== KIND_REPORT && !coPilots && ticket.live !== true) {
    throw new DeckRefusal(`a ${item.kind}'s ticket is the live ticket, and ${item.ticket} is not live; deck_ticket take it first`);
  }
  // A report closes a ticket only once its newest gate2 is resolved: a ticket is not done while its Gate 2 is open (slice-estimates L7).
  if (item.kind === KIND_REPORT) {
    const gate2 = deck.items.findLast((other) => other.kind === KIND_GATE2 && other.ticket === ticket.id);
    if (gate2 && isOpen(gate2)) throw new DeckRefusal(`a report closes ${item.ticket} once its gate2 is resolved, and ${gate2.id} is open`);
    // The user's Dismiss closes a gate2 unsigned (merge-first L8): read off its resolution, no stored field.
    if (gate2?.resolution === DISMISSED_BY_USER) {
      throw new DeckRefusal(`a report closes ${item.ticket} once a gate2 is signed, and ${gate2.id} was dismissed unsigned; post a gate2 the user signs`);
    }
    return ticket;
  }
  // One open gate of a kind per ticket: a second is the same card twice. A revised gate1 supersedes its older one instead (spec 5, A1), unless the older one is signed.
  const twin = deck.items.find((other) => other.kind === item.kind && other.ticket === ticket.id && isOpen(other) && (!replacesGate(item.kind, ticket) || chosenOf(other) === SIGN_OFF));
  if (twin) throw new DeckRefusal(`${item.ticket} already has an open ${item.kind}, ${twin.id}; resolve it before posting another`);
  for (const stray of item.kind === KIND_GATE2 ? ownBranchGaps(deck.records, ticket, item.pr) : []) throw new DeckRefusal(stray);
  return ticket;
}

/** What `resolveItem` and `dismissItem` say to a chat (L7): it is answered, never ended. */
const NEVER_CLOSED = 'a chat is never closed; answer it with deck_reply';
/** Only the user closes a thread they opened, with Close on its page (ADR 0109). */
const USER_CLOSES = 'a thread the user opened: the user closes it from its page; answer it with deck_reply';

/** How close together two identical replies are one reply said twice (`addReply`). */
const REPEAT_MS = 10_000;

/**
 * The thread named, or the refusal — with its messages array in place, so a caller may push into it whether or not the deck that held
 * it had one. It is separate from the rule below because reopening is the one write that starts from a *closed* thread, and that is the
 * only line the two do not share.
 */
function threadIn(deck, id) {
  const item = deck.items.find((candidate) => candidate.id === id);
  if (!item) {
    // An archived thread takes nothing and never moves back live (store-durability spec 8, A2).
    const archived = archivedItem(id);
    if (archived) throw new DeckRefusal(`item ${id} is archived (closed ${String(archived.resolvedAt).slice(0, 10)}); post a new thread`);
    throw new DeckRefusal(`no item ${id} on the deck`);
  }
  if (!Array.isArray(item.replies)) item.replies = [];
  return item;
}

/** Read the deck, change the one thread named, write it back: the one place "a closed thread takes nothing more" is a rule.
 * `held` is a deck already read, written here; `unwritten` is one the caller writes. */
function writeToThread(id, change, held, unwritten) {
  const deck = unwritten ?? held ?? readDeck();
  const item = threadIn(deck, id);
  if (!isOpen(item)) {
    throw new DeckRefusal(`item ${id} is closed: ${item.resolution}. Post a new item to reopen the argument.`);
  }

  change(deck, item);
  if (!unwritten) writeDeck(deck);
  return item;
}

/**
 * Attach the human's reply to an item. Returns the item as it now stands.
 *
 * A thread the pilot closed while the user was typing takes their reply rather than throwing it away: it reopens exactly as the Reopen
 * control does, and the reply then lands in a thread that is open. Found at Gate 2 on 2026-09-22, when a resolution arrived under an
 * open thread page and the words already in the box were refused and lost — "i dont want that to happen again". Refusing the post and
 * re-filling the box was the alternative, and it still costs the user a second send. The two checks above run first, so an empty reply,
 * or one carrying a credential, is still refused and reopens nothing.
 *
 * Reopening is its own write, so a store that fails to write *between* the two leaves the thread open with the reopening in it and the
 * reply not yet said. That is the accepted shape rather than an oversight: folding both into one write would mean a second way into
 * `writeToThread`, whose whole point is that "a closed thread takes nothing more" is one rule in one place. It is also the benign
 * direction to fail in — the thread is open afterwards, so the user pressing the button again gets their words in, which is exactly
 * what the closed thread would not let them do.
 */
export function addReply(id, said, files = []) {
  if (!files.length || typeof said !== 'string' || said.trim()) requireText('reply', said); // files alone need no words (deck-media E17)
  refuseCredentials('this reply', said);

  const read = readDeck();
  const thread = threadIn(read, id);
  // Before the repeat check and any reopen (report-record L1, L6): a record takes no reply, whoever sends it.
  if (isRecord(thread)) refuseRecordReply(read.items, thread);
  // Assume the default on a blocking question is the user's answer with its recommended option, anything typed beside it kept, and makes it plain (ticket-states spec 17, S18).
  const press = chosenOf({ options: [ASSUME_DEFAULT], replies: [{ from: 'user', text: said }] }) === ASSUME_DEFAULT;
  // A debt step has no default, so a forced press is refused rather than stored as an answer (stuck-stash spec 5, QA-F1).
  if (press && isBlocking(thread) && !hasDefault(thread)) throw new DeckRefusal(`item ${id} has no default, so ${ASSUME_DEFAULT} answers nothing; it waits for the user's own answer`);
  const pressed = press && thread.kind === KIND_QUESTION && typeof thread.recommended === 'string';
  const answer = pressed ? thread.recommended + said.slice(ASSUME_DEFAULT.length) : said;
  const assumed = pressed && isBlocking(thread);
  const text = assumed ? answer : said;
  // A double-clicked option arrived twice on 2026-09-25 (independence spec 22.3): the
  // same words as the thread's last message, from the user, inside ten seconds, are
  // that one reply again and are not stored a second time; a second Assume the default
  // finds the question already plain, and its first press's answer last.
  const last = thread.replies.at(-1);
  const choice = chosenOf({ options: thread.options, replies: [{ from: 'user', text }] });
  const signing = choice === SIGN_OFF;
  // Before the repeat check: a double-clicked Sign off on a gate2 is refused, not a second landing,
  // and any press on a landed, landing or queued gate2 is refused, so it cannot withdraw that Sign off (gate-stays-signed spec 3).
  if (choice !== null && thread.kind === KIND_GATE2) refuseLanding(thread);
  if (!files.length && last?.from === 'user' && (last.text === text || last.text === answer) && Date.now() - Date.parse(last.repliedAt) < REPEAT_MS) {
    return thread;
  }

  if (signing) refuseSignOffBlocked(read.items, thread);

  // A reopen is its own write, so only an open thread's read is still the store's and serves this write too (S7).
  const open = isOpen(thread);
  if (!open) reopenItem(id);

  return writeToThread(id, (deck, item) => {
    deck.seq = seqOf(deck) + 1;
    const reply = { from: 'user', text, repliedAt: new Date().toISOString(), seq: deck.seq, ...(files.length ? { files } : {}) };
    item.replies.push(reply);
    claimForExplorer(item); // a steps thread's first reply makes it the explorer's, in this write (steps-thread-explorer L3)
    if (assumed) delete item.blocking;
    // The user's answer resumes a ticket it paused, in this same write (blocked-yellow-yields spec 3, A3).
    resumeIn(deck, item);
    if (item.kind !== KIND_HANDOFF || chosenOf(item) !== HANDOFF_FAILED) return;
    // A press on a hand-off the pilot acknowledged did not fail (L8).
    const ack = item.replies.find((message) => message.from === 'pilot');
    // A chain hand-off that failed would otherwise lose the ticket it was meant to
    // start (QA F2): `chainNext` took the ticket when it posted this hand-off
    // (`deck/chain.mjs`), so Handoff failed hands it back to Tickets. It takes it live
    // (ticket-states spec 13), so that is put down; a hand-off from before that resolved it.
    // A chain that filled both stage lanes took `also` with it (three-lanes A4), so that is put down too.
    if (typeof item.next === 'string') {
      for (const id of [item.next, ...(item.also ?? [])]) {
        const ticket = deck.items.find((candidate) => candidate.id === id);
        if (ticket) {
          delete ticket.live;
          delete ticket.resolution;
          delete ticket.resolvedAt;
        }
      }
      return;
    }
    if (ack) reply.pickedUpAt = ack.repliedAt;
  }, open ? read : undefined);
}

/**
 * The user replies a pass carries to its new owner (spec 5; steps-thread-explorer spec 4): those nobody was handed, and, when the
 * explorer passes (only ever to the pilot), those it was handed and has not answered. The caller unhands a held one, so the pilot's
 * untaken wait takes it as it takes one nobody was handed; a pilot-owned thread never falls back. Pure; asked
 * before the pass message is pushed, which would itself read as the explorer's answer.
 */
export function heldOnPass(item, writer) {
  const unanswered = (reply, index) => writer === 'explorer' && [reply.deliveredTo].flat().includes(writer) && !answeredBy(item, index, writer);
  return item.replies.filter(
    (reply, index) => reply.from === 'user' && Number.isInteger(reply.seq) && (!reply.deliveredAt || unanswered(reply, index)),
  );
}

/** The standing lander's one word to the pilot (standing-lander L5). */
const NEEDS_ATTENTION = /^Needs attention:/;

/**
 * The pilot's own message in a thread it posted — the push-back that makes an item an argument rather than a form. It carries no
 * sequence number, and that is the mechanism rather than an omission: a sequence number is what wakes a waiting session, and no session
 * may be woken by its own words. A pass does wake one — the new owner, with the user's words it carries. `promise: true` is stored on
 * the message: the thread is owed until the pilot's next reply (yellow-lane A2, `deck/owed.mjs`). The lander's `Needs attention:` on a
 * signed or landed gate2 is the other: a deck line under its byline, whoever owns the gate2, since it has no `SendMessage` (L8). `rows`
 * is the process list already read for a `Land again`.
 */
export function addPilotMessage(id, text, author, to, promise, files = [], rows) {
  requireText('message', text);
  refuseCredentials('this message', text);
  if (promise !== undefined && promise !== true) throw new DeckRefusal('promise is true or left out');

  return writeToThread(id, (deck, item) => {
    const refusal = to === undefined ? null : passRefusal(item, writerKind(author), to);
    if (refusal) throw new DeckRefusal(refusal);
    const repliedAt = new Date().toISOString();
    // The pilot's Resolving and Land again on a landing conflict are its whoever owns the gate2 (L7).
    const landingWord = to === undefined && landingReply(item, text, writerKind(author), repliedAt, rows);
    // The lander has no SendMessage (standing-lander L5, L8): its `Needs attention:` on a gate2 it lands is the deck line that wakes
    // the pilot. No `touchRuns`: the lander is not the run's writer, so its line neither refreshes nor undismisses the run.
    const landing = chosenOf(item) === SIGN_OFF || item.landing?.state === 'landed';
    const attention = to === undefined && item.kind === KIND_GATE2 && landing && writerKind(author) === 'lander' && NEEDS_ATTENTION.test(text);
    if (attention) return void item.replies.push({ ...deckLine(deck, EVENT.needsAttention, text, repliedAt), ...bylineOf(author) });
    if (to === undefined && !landingWord && !mayWrite(item, writerKind(author))) throw notTheOwner(item);
    // The summoned explorer hands its steps thread back to the pilot and nothing else (steps-thread-explorer S4, A1).
    if (to !== undefined && writerKind(author) === 'explorer' && (to !== 'pilot' || item.kind !== KIND_STEPS)) throw new DeckRefusal(`item ${id}: the explorer passes only its steps thread, and only to the pilot`);
    // The pilot's one reply on a record, the Findings: reply, asks nothing either (ADR 0148, A3).
    if (isRecord(item)) refuseAsks(reportAskGaps(text, [], 'reply'));
    // The pilot's findings go into its report, which they close (gate2-frees-lane spec 4, reports-out-of-start L2).
    findingsOn(item, text, writerKind(author), repliedAt);
    touchRuns(deck, item.repo);
    const message = { from: 'pilot', ...bylineOf(author), text, repliedAt, ...(promise && { promise }), ...(files.length ? { files } : {}) };
    // The pass and the message that says it are one write (A3): neither lands alone.
    if (to !== undefined) {
      notePass(item, ownerOf(item), to); item.owner = to;
      // A user reply nobody has been handed goes with the thread (spec 5): fresh sequence
      // numbers put it past every cursor, so the new owner's next wait or read hands it
      // over, and the pass names what it carries so the state reads through to it.
      const inFlight = heldOnPass(item, writerKind(author));
      for (const reply of inFlight) {
        reply.seq = deck.seq = seqOf(deck) + 1;
        delete reply.deliveredAt; delete reply.deliveredTo; // unhanded: the new owner's untaken wait takes it (Q4)
      }
      if (inFlight.length) message.carries = inFlight.map((reply) => reply.seq);
    }
    item.replies.push(message);
  });
}

/**
 * A landing that ends short (three-lanes spec 15, L7): refused, or its main PR unknown (`mainLine`'s
 * `main gets pilot: unknown (<why>)`, one-integration-line spec 3). Its line is the pilot's to act on,
 * whoever owns the gate2.
 */
export function isShortLanding({ ok, line }) {
  return !ok || /^main gets pilot: unknown \(.*\)$/m.test(String(line ?? ''));
}

/** A landing's state and its thread line, set on the item in hand. A short landing's line is `from: 'deck'` with a `seq`, which wakes the pilot and never reads as the user (L7). */
function landOn(deck, item, text, landing, short = false) {
  const at = new Date().toISOString();
  item.landing = landing(item.landing, at, item);
  if (!short) item.replies.push(deckLine(deck, EVENT.landingProgress, text, at));
  else item.replies.push(deckLine(deck, EVENT.landingShort, text, at));
}

/**
 * A landing's state and the thread line that says it, in one write (gate2-lands L4, ADR 0111).
 * Any other line is pilot-kind with the deck's byline and no `seq`, so it wakes no session. A closed
 * gate2 still takes it: a landing that settles after a Dismiss must not stay running for ever.
 */
function writeLanding(gate2Id, text, landing, { short = false, within, held } = {}) {
  const deck = held ?? readDeck();
  const item = threadIn(deck, gate2Id);
  landOn(deck, item, text, landing, short);
  within?.(deck);
  writeDeck(deck);
  return item;
}

/** A landing started: `running`, the worktree it runs in on the thread (gate2-frees-lane spec 2), `within(deck)` in the same write, on `held` where the caller just read the deck; `holdLanding` adds its child's pid (never-stuck spec 21). */
export function beginLanding(gate2Id, { worktree, within, held }) {
  return writeLanding(gate2Id, `landing started in ${worktree}`, (_, at) => ({ state: 'running', startedAt: at }), { within, held });
}

/**
 * What the press took live (gate2-frees-lane spec 1): one `from: 'deck'` line with a `seq` on the gate2, naming each
 * ticket `fillLanes` took, which wakes the pilot once. The lander is the deck's to start, never the pilot's
 * (standing-lander L1, L11: `ensureLander` in `deck/lander.mjs`), so no line names it. An empty fill writes nothing. `unwritten` is `noteDeck`'s.
 */
export function noteLaneFilled(gate2Id, taken, unwritten) {
  return taken.length === 0 ? undefined : noteDeck(gate2Id, EVENT.laneFreed, `lane freed: ${taken.join(', ')} taken live at the press`, unwritten);
}

/** One `deckLine` on an item, naming its `event`, which says whether it wakes the pilot. It never reads as the user (L7). `unwritten` is a deck the caller writes. */
export function noteDeck(id, event, text, unwritten) {
  const deck = unwritten ?? readDeck();
  const item = threadIn(deck, id);
  item.replies.push(deckLine(deck, event, text, new Date().toISOString()));
  if (!unwritten) writeDeck(deck);
  return item;
}

/** How long a conflict waits for the pilot's `Resolving` before it is the user's (gate2-frees-lane A1). */
export const CONFLICT_TURN_MS = 15 * 60_000;

/** The worktree land's exit 3 kept (spec 5): the dir its line names, stored only when it is an absolute, linked worktree of the gate2's repository, never the checkout itself, because it is handed to an agent as its worktree. */
function conflictOf({ code, line }, gate2) {
  // Land's last line alone (no `m`), and its last lander tail, so neither an earlier line nor a conflicting file's name moves the dir.
  const dir = code === 3 ? LANDER_LINE.exec(String(line ?? ''))?.[1] : undefined;
  return keptWorktree(dir, gate2);
}

/** A settled landing: `landed` with its SHA, or `refused`, with an exit 3's kept worktree; `line` is land's own words, or the deck's refusal; its child's pid stays, so `Land again` is refused while that child lives (never-stuck spec 22). */
const settled = (outcome) => (previous, at, gate2) => {
  const { ok, sha, line } = outcome;
  const dir = ok ? undefined : conflictOf(outcome, gate2);
  const held = previous?.pid === undefined ? {} : { pid: previous.pid };
  return { state: ok ? 'landed' : 'refused', startedAt: previous?.startedAt ?? at, at, ...(ok && sha ? { sha } : {}), ...(dir ? { conflict: { dir, at } } : {}), ...held, line };
};

export function settleLanding(gate2Id, outcome, { within, held } = {}) {
  return writeLanding(gate2Id, outcome.line, settled(outcome), { short: isShortLanding(outcome), within, held });
}

/** What a landing the last daemon left running reads once this one starts (spec 7, A3). */
export const LANDING_INTERRUPTED = 'landing interrupted: the deck restarted; check your pilot branch on origin';

/**
 * The daemon's start-up sweep (spec 7, A3): each landing still `running` reads interrupted, in one write, before this daemon takes a press, but one `spare`
 * names: one `adoptLandings` adopted (never-stuck spec 21). Answers how many it settled. */
export function interruptLandings(spare) {
  const deck = readDeck();
  const running = deck.items.filter((item) => item.kind === KIND_GATE2 && item.landing?.state === 'running' && !spare(item));
  for (const item of running) landOn(deck, item, LANDING_INTERRUPTED, settled({ ok: false, line: LANDING_INTERRUPTED }), true);
  if (running.length) writeDeck(deck);
  return running.length;
}

/** A press held behind `behindId`'s landing in its repository (gate2-frees-lane spec 7): a settle there starts it. */
export const queueLanding = (gate2Id, behindId, held) => writeLanding(gate2Id, `landing queued behind ${behindId}`, (_, at) => ({ state: 'queued', pressedAt: at }), { held });

/**
 * A gate2 lands at most once (spec 3, 6): any press is refused, from the stored state, while this gate2 is
 * landed, landing, queued or refused (lander L7: the lander lands a refusal again, not a second press). Another landing in its repository refuses nothing; the press queues (spec 7).
 */
function refuseLanding(gate2) {
  const { landing } = gate2;
  if (landing?.state === 'landed') {
    throw new DeckRefusal(`gate2 ${gate2.id} is landed at ${landing.sha?.slice(0, 7) ?? 'an unknown SHA'}; nothing run`);
  }
  const since = (iso) => new Date(iso).toTimeString().slice(0, 5);
  if (landing?.state === 'running') throw new DeckRefusal(`gate2 ${gate2.id} is landing since ${since(landing.startedAt)}; nothing run`);
  if (landing?.state === 'queued') throw new DeckRefusal(`gate2 ${gate2.id} is queued to land; nothing run`);
  if (landing?.state === 'refused') throw new DeckRefusal(`gate2 ${gate2.id} did not land; the lander lands it again, not a second press; nothing run`);
}

/** Who is writing: the stamped kind, and an unstamped call is the pilot's, as for a wait (A8). */
const writerKind = (author) => (author === undefined ? 'pilot' : authorKind(author));

/** The refusal names the owner, so the agent refused knows where its point goes (spec 4). */
const notTheOwner = (item) => new DeckRefusal(ownerRefusal(item));

/**
 * Only a thread's owner writes on it (ADR 0041), passes aside (`passRefusal`): a helper may
 * reply on a thread the pilot owns (A5). A short landing's line is the pilot's whoever owns
 * the gate2, so the pilot answers it there without taking the thread (L7).
 */
function mayWrite(item, kind) {
  const owner = ownerOf(item);
  if (kind === owner) return true;
  if (kind === 'pilot' && lastSaid(item)?.from === 'deck') return true;
  return owner === 'pilot' && HELPER_KINDS.includes(kind);
}

/**
 * Close a thread. Only its owner does this (A6), and never as a side effect of the
 * user replying (§3 Thread): the user answering is what starts the argument,
 * not what ends it.
 */
export function resolveItem(id, resolution, author, unwritten) {
  requireText('resolution', resolution);
  refuseCredentials('this resolution', resolution);

  return writeToThread(id, (deck, item) => {
    if (item.kind === KIND_CHAT) throw new DeckRefusal(`item ${id} is the chat: ${NEVER_CLOSED}`);
    if (item.kind === KIND_USER) throw new DeckRefusal(`item ${id} is ${USER_CLOSES}`);
    if (item.kind === KIND_STEPS) throw new DeckRefusal(`item ${id} is a ticket's human steps: only the user's Done closes it (human-steps L3)`);
    if (writerKind(author) !== ownerOf(item)) throw notTheOwner(item);
    // A blocking item is never answered for the user (S18), but for the pilot's close of a question (blocking-close L1, ADR 0178).
    const [pilotClose, claimed] = [isPilotClose(item, resolution, author), pilotCloseClaimed(resolution)];
    if (isBlocking(item) && !messagesOf(item).some((message) => message?.from === 'user') && !pilotClose) {
      throw new DeckRefusal(`item ${id} is a blocking ${item.kind} the user has not answered; it waits for their reply${hasDefault(item) ? ` or ${ASSUME_DEFAULT}` : ''}${mayPilotClose(item) ? `, or the pilot's \`Moot: <why>\` / \`Assumed: <what>\`` : ''}${isVetoed(item) ? '; the user reopened your close, so only their answer clears it' : ''}`);
    }
    if (!pilotClose && claimed) throw new DeckRefusal(`item ${id}: \`${claimed}\` is a pilot close, which needs an open blocking question the user has neither answered nor vetoed, never this ${item.kind}; close it in plain words (spec 4, 6)`);
    // Read before the close: a closed thread chooses nothing. Only a Sign off moves a ticket (L11).
    const signed = chosenOf(item) === SIGN_OFF;
    // A gate passes only on its Sign off press (merge-first spec 6, L12): typed approval closes nothing, and the user's Dismiss is a stale gate's exit (L8).
    if (isGate(item.kind) && !signed) {
      throw new DeckRefusal(
        `${item.id} is a ${item.kind} the user has not signed: ask them to press Sign off on it, or to Dismiss it there; typed approval does not pass a gate`,
      );
    }
    // A Sign off pressed before a question was posted still waits for it (QA F1).
    if (signed) refuseSignOffBlocked(deck.items, item);
    touchRuns(deck, item.repo);
    item.resolution = resolution;
    item.resolvedAt = new Date().toISOString();
    if (author !== undefined) item.resolvedBy = authorKind(author);
    // An agent's close the user did not sign leaves them a notice, in this same write (L6, A4).
    // A reopened thread's earlier notice does not outlive this close.
    if (!SILENT_KINDS.includes(item.kind) && !signed) item.notice = true;
    else delete item.notice;
    // A ticket closed outright is no longer live (L9), and its co-pilot is released (waiting-on-you spec 6).
    if (item.kind === KIND_TICKET) { delete item.live; if (typeof item.repo === 'string') releaseIn(deck, item.repo, id); }
    const ticket = item.ticket === undefined ? undefined : deck.items.find((candidate) => candidate.id === item.ticket);
    // Signing a gate1 turns its ticket yellow and writes its plan by reference, in this same write (ticket-states spec 1, 7; L3, L5, L7); a re-cut's mark goes with the plan it re-cut (never-stuck spec 6).
    if (item.kind === KIND_GATE1 && signed && ticket?.kind === KIND_TICKET && stateOf(ticket) === 'red') {
      enterStage(deck, ticket, 'yellow');
      ticket.plan = planOf(item);
      for (const field of ['live', 'recut']) delete ticket[field];
    }
    // The pilot's close of the question that paused a ticket resumes it, in this same write (blocking-close spec 2; A3).
    if (pilotClose) resumeIn(deck, item);
  }, undefined, unwritten); // as `noteDeck`'s: the caller writes it
}

/**
 * The user has seen a closed thread (spec 8, L6): opening it or its × deletes its notice. Only
 * a notice that is there is written away, so a thread GET with none writes nothing.
 */
export function clearNotice(id) {
  const deck = readDeck();
  const item = threadIn(deck, id);
  if (item.notice !== undefined) {
    delete item.notice;
    writeDeck(deck);
  }
}

/**
 * Mark all seen (notifications-seen spec 4, L3): the notices `ids` lists, or with no `ids` every one,
 * go in one write, and a press that finds none writes nothing.
 */
export function clearAllNotices(ids) {
  const deck = readDeck();
  const noticed = deck.items.filter((item) => item.notice !== undefined && (ids?.includes(item.id) ?? true));
  for (const item of noticed) delete item.notice;
  if (noticed.length > 0) writeDeck(deck);
}

/** A record that asks is refused naming each line (ADR 0148, spec 4, 5). */
function refuseAsks(gaps) {
  if (gaps.length > 0) throw new DeckRefusal(`a closing report asks nothing (ADR 0148); ${gaps.join('; ')}`);
}

/** A user's reply on a record is refused naming the repository's chat (ADR 0148, A2); with no chat yet, `/`. */
function refuseRecordReply(items, record) {
  const chat = items.find((item) => item.kind === KIND_CHAT && sameRepo(item.repo, record.repo));
  const where = chat ? `/thread/${chat.id}` : '/';
  throw new DeckRefusal(`a closing report is a record and takes no reply (ADR 0148); say it on the chat: ${where}`);
}

/** Sign off on a gate waits on its press set, a gate1's or signoff's plain questions too (gate1-over-plain-questions L2, L3, `gateHolds`). */
function refuseSignOffBlocked(items, gate) {
  const open = gateHolds(items, gate).press;
  if (open.length === 0) return;
  if (gate.kind === KIND_GATE2) throw gate2Refusal(`gate2 ${gate.id}`, gate.ticket, open);
  throw new DeckRefusal(`Sign off on ${gate.kind} ${gate.id} waits for ${open.length} open question(s) here: ${open.join(', ')}; answer each, or let its default close it, first`);
}

/** A signed gate1's plan: its references, the slug its artefact sits under (`docs/design/<slug>/`, or `plans/<slug>/` read at `planVersion`), the slice count, its `layers`, and `surface` as a boolean, each absent on a gate1 posted before it was required (L2), and what `signingOf` keeps of the signing. */
function planOf({ artefact, branch, sha, planVersion, sliceCount, surface, id, body, files }, layers = expectedSize(body)?.layers) {
  return { artefact, branch, sha, ...(planVersion && { planVersion }), slug: artefact.split(/[\\/]/).at(-2), sliceCount, ...(layers && { layers }), gate1: id, ...(typeof surface === 'boolean' ? { surface } : {}), ...signingOf({ surface, body, files, sha, planVersion }) };
}

/**
 * Open a closed thread again — the user's doing and nobody else's (spec 21).
 * The pilot closes a thread and the user may disagree with how; before this
 * their only move was to post a new item, which loses the argument the old one
 * held. There is deliberately no tool for it: the pilot closes, the user
 * reopens, and only `resolveItem` closes it again.
 *
 * The closing words move into the thread as the pilot's own message, stamped
 * with the moment they were said, before the two fields are cleared; a Close's
 * are the user's own `Closed.`, already in the thread, and are not moved. That is
 * what keeps them — the item carries one `resolution` and a second closing
 * would write over the first, so a thread argued twice would lose half its
 * history if the field were left in place instead.
 *
 * The reopening itself is silent (L8, ADR 0049): no user message, no sequence
 * number. Pressing Reopen is the user making room to speak, not speaking, and a
 * stored "Reopened." with a seq woke a parked pilot with nothing to say. The
 * pilot hears about a reopened thread when the user types into it: `addReply`
 * reopens first and its own reply carries the seq that wakes. `REOPENED` stays
 * in `items.mjs` because older stores hold it and `chain.mjs` filters it.
 * `touchRuns` is not called for the same reason `addReply` does not call it —
 * this is the human at the page, not a session working.
 */
export function reopenItem(id) {
  const deck = readDeck();
  const item = threadIn(deck, id);
  if (isOpen(item)) {
    throw new DeckRefusal(`item ${id} is already open; only deck_resolve closes one`);
  }
  // Its words and slice count already live in the ticket it merged into; reopened, they would count twice (QA F2).
  if (item.mergedInto !== undefined) throw new DeckRefusal(`item ${id} is merged into ${item.mergedInto}; reopen that ticket instead`);
  if (item.kind === KIND_STEPS) throw new DeckRefusal(`item ${id} is a ticket's human steps: its Done closed the ticket too, so it is not reopened`);
  if (isGate(item.kind) && /^superseded by itm_\w+$/.test(item.resolution ?? '')) throw new DeckRefusal(`${item.kind} ${id} is ${item.resolution}; ${item.kind === KIND_GATE1 ? 'the revised Gate 1 carries the plan' : 'press on the newer one'}`); // spec 5, QA B1

  // Pushed again, a Close's words would read as the pilot's (spec 1).
  if (item.resolution !== CLOSED_BY_USER) {
    item.replies.push({
      from: 'pilot',
      ...(item.resolvedBy === undefined ? {} : { author: item.resolvedBy }),
      text: `${CLOSED_WITH} ${item.resolution ?? ''}`.trim(),
      repliedAt: item.resolvedAt,
    });
  }
  delete item.resolution;
  delete item.resolvedAt;
  for (const field of ['resolvedBy', 'dueAt']) delete item[field]; // a reopened reminder waits again with its first date (system-reminders E8)
  // A ticket reopened after its report closed it is green again, the state it closed from (ticket-states spec 1).
  if (item.kind === KIND_TICKET && item.state === 'closed') enterStage(deck, item, item.smallAt === undefined ? 'green' : 'red'); // a small job had no plan, so it is planned, or small again

  writeDeck(deck);
  return item;
}

/**
 * The human at a hand-off item's own page closing it without the pilot (S17,
 * spec 27). A hand-off is posted by a hook and A11 gives it no rendering of
 * its own, so nothing closed one until now — it sat on the home queue and in
 * the status line's waiting count until the pilot happened to read it, which
 * for a kind the pilot never replies to could be never.
 *
 * The resolution is fixed rather than typed, because there is no argument to
 * record: `DISMISSED_BY_USER` is `resolveItem`'s field with a mechanical
 * word for it, and that is the whole of what this does beyond `writeToThread`
 * already refusing a thread that is closed already, the same refusal any
 * other write to one gets.
 *
 * No `touchRuns`, no reply pushed, no `seq` bump — the same absence
 * `reopenItem`'s own comment explains: this is the human at the page, not a
 * session working, and nothing here is an argument for the thread to carry.
 * The undo is the Reopen button spec 21 already gives every closed thread, so
 * there is no confirmation here either.
 *
 * L27 says Dismiss is for a kind the deck does not know, not a way around the
 * pilot's own tools — the button is only ever drawn for one, but the button is
 * not what a POST has to come from, so this refuses a known kind itself
 * rather than trusting the page to have been the only way here. A gate1 or
 * gate2 is the exception (merge-first L8): `deck_resolve` refuses one the user
 * has not signed, so Dismiss is how a stale gate leaves.
 */
export function dismissItem(id) {
  return writeToThread(id, (deck, item) => {
    if (item.kind === KIND_CHAT) throw new DeckRefusal(`item ${id} is the chat: ${NEVER_CLOSED}`);
    // A gate the user has not signed is refused to deck_resolve, so Dismiss is its exit (merge-first L8);
    // it closes the gate unsigned and moves no ticket. A gate2 whose landing settled stays signed (three-lanes A8).
    if (isKnownKind(item.kind) && !isGate(item.kind)) {
      throw new DeckRefusal(
        `item ${id} is a ${item.kind}, a kind the deck already knows how to hand off; only deck_resolve closes it`,
      );
    }
    item.resolution = settledLanding(item.landing) ?? DISMISSED_BY_USER;
    item.resolvedAt = new Date().toISOString();
    // A queued landing goes with its gate2: no later settle starts what the user dismissed (gate2-frees-lane spec 7).
    const line = 'landing dismissed while queued; nothing run';
    if (item.landing?.state === 'queued') landOn(deck, item, line, settled({ ok: false, line }), true);
  });
}

/** A settled landing's word for its gate2 (three-lanes A8): a Dismiss after it unsigns nothing. */
function settledLanding(landing) {
  if (landing?.state === 'landed') return `landed ${landing.sha?.slice(0, 7) ?? 'at an unknown SHA'}`;
  if (landing?.state === 'refused') return 'landing refused';
  if (landing?.state === 'interrupted') return 'landing interrupted'; // an imported store's (portable-store S6)
  return undefined;
}

/**
 * The user closing an open question or user thread from its page (spec 7, L11, L12). The
 * resolution and the user's `CLOSED` line land in one write, and the line
 * carries a sequence number, so a session parked in `deck_wait` is woken by it
 * the way `reopenItem`'s line wakes one. A `signoff` or a `walkthrough` is
 * refused: a gate is passed by the user's explicit word, never by a button that
 * also means "go away". An unknown kind is Dismiss's. The undo is Reopen.
 */
export function closeItem(id) {
  return writeToThread(id, (deck, item) => {
    if (!CLOSABLE_KINDS.includes(item.kind)) {
      throw new DeckRefusal(`item ${id} is a ${item.kind}; only a question, a user thread, a steps thread or a reminder can be closed from the page`);
    }
    const now = new Date().toISOString();
    if (item.kind === KIND_STEPS || (item.kind === KIND_REMINDER && !item.dueAt)) return doneOn(deck, item, now); // Done, or a reminder nobody was told of: no reply `seq` (human-steps L4)
    deck.seq = seqOf(deck) + 1;
    item.replies.push({ from: 'user', text: CLOSED, repliedAt: now, seq: deck.seq });
    item.resolution = CLOSED_BY_USER;
    item.resolvedAt = now;
  });
}

export { mayWrite };
