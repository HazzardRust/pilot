/**
 * The thread screen's `reply` region as data (rune-deck-ui S9, spec 3, 5, 6c): what the page's `REPLY` slot
 * offers (`renderReplySlot`, `renderReopenForm`), as the options the user can press, which of them confirm in
 * place, which the page draws disabled (`locked`), whether Close sits beside Send, and whether the thread can be
 * dismissed, with the page's own words over the box and in each confirm. `replyView` is pure; the posts are the Rune deck's `Action`s.
 */
import {
  ASSUME_DEFAULT, CLOSABLE_KINDS, GATED_KINDS, HANDOFF_FAILED, KIND_AUDIT, KIND_CREW_HANDOFF, KIND_HANDOFF, KIND_LESSON,
  KIND_QUESTION, KIND_STEPS, KIND_WALKTHROUGH, NOT_YET, SIGN_OFF, TEACH_ME, askFor, chosenOf, isGate, isKnownKind, isOpen, isRecord,
  lastSaid, pressLock,
} from '../items.mjs';
import { hasDefault } from '../blocked-shape.mjs';
import { picturesOf } from '../pictures-state.mjs';
import { closeAsk, promptOf } from '../ui/render-parts.mjs';

const NONE = { mode: 'none', options: [], dismiss: false };

/**
 * An option as the page draws it (`renderChoice`): `locked` is its `disabled`, set once the thread holds a press;
 * `recommended` its quiet "(recommended)" mark, which only the pilot's own answers carry; `sent` the press the
 * thread holds.
 */
const option = (label, confirm, chosen, recommended = false) => ({ label, confirm, locked: chosen !== null, recommended, ...(label === chosen && { sent: true }) });

/** `renderChoices`: the pilot's answers, a verdict's each confirmed; Assume the default on a blocking thread that has one (`hasDefault`); Teach me last. */
function choices(item) {
  const verdict = GATED_KINDS.includes(item.kind);
  const chosen = pressLock(item);
  // A signed gate keeps Not yet pressable until its landing is under way; after a Not yet, Sign off stays pressable.
  const withdrawable = isGate(item.kind) && chosen === SIGN_OFF && !['queued', 'running', 'landed', 'refused'].includes(item.landing?.state);
  const reopened = isGate(item.kind) && chosen === NOT_YET;
  const chosenFor = (label) => ((withdrawable && label === NOT_YET) || (reopened && label === SIGN_OFF) ? null : chosen);
  return [
    ...(Array.isArray(item.options) ? item.options : []).filter((o) => o !== TEACH_ME).map((label) => option(label, verdict, chosenFor(label), label === item.recommended)),
    ...(hasDefault(item) ? [{ ...option(ASSUME_DEFAULT, false, chosen), offer: 'assume' }] : []),
    { ...option(TEACH_ME, false, chosen), offer: 'teach' },
  ];
}

/** An item's own options as they stand (`renderOwnChoices`); a handoff's Handoff failed confirms (`renderHandoffChoices`). */
function own(item) {
  // A lesson's trial press locks its row only until an agent answers it (`renderLessonChoices`).
  const chosen = item.kind !== KIND_LESSON || lastSaid(item)?.from === 'user' ? chosenOf(item) : null;
  return (Array.isArray(item.options) ? item.options : []).map((label) => option(label, label === HANDOFF_FAILED, chosen));
}

/** Each kind's options, as `KIND_RENDERERS` draws them; a kind not there offers none. */
export function optionsOf(item) {
  if (item.kind === KIND_QUESTION || GATED_KINDS.includes(item.kind)) return choices(item);
  if (item.kind === KIND_WALKTHROUGH) return [option(SIGN_OFF, true, chosenOf({ ...item, options: [SIGN_OFF] }))];
  if ([KIND_AUDIT, KIND_LESSON, KIND_HANDOFF, KIND_CREW_HANDOFF].includes(item.kind)) return own(item);
  return [];
}

/** The words a confirming option asks with and its button says (`renderConfirmed`, `renderHandoffChoices`): a handoff's kind sentence, else `Send “option”?`. */
export const confirmWords = (item, label) => ({
  ask: GATED_KINDS.includes(item.kind) || item.kind === KIND_WALKTHROUGH ? `Send “${label}”?` : askFor(item.kind) ?? '',
  yes: 'Confirm',
});

/**
 * `query` is `{ id }`, the page's `REPLY` slot: an id the live deck does not hold (archived, or gone) offers
 * nothing; a closed thread offers Reopen; an open record nothing; an open thread its reply box, its options,
 * Close on a question or a user thread (`renderSend`), and Dismiss on a gate or an unknown kind. A box that posts
 * carries its thread's `id`, the page's form `action`: a press posts there, never to a thread the window moved to.
 */
export function replyView(reads, { id }) {
  const item = reads.items.find((each) => each.id === id);
  if (!item) return NONE;
  // A steps thread's Done closed its ticket too, so `reopenItem` refuses it and the page draws no press (human-steps L4).
  if (!isOpen(item)) return item.kind === KIND_STEPS ? NONE : { mode: 'reopen', id, options: [], dismiss: false };
  if (isRecord(item)) return NONE;
  const { label, placeholder } = promptOf(item);
  const options = optionsOf(item).map((each) => (each.confirm ? { ...each, ask: confirmWords(item, each.label).ask } : each));
  // Only an open, unsigned walkthrough has the page's "Get screenshots for me" (`renderPicturesForm`).
  const pictures = picturesOf(item);
  const view = { mode: 'reply', id, prompt: { label, placeholder }, options, dismiss: !isKnownKind(item.kind) || isGate(item.kind), ...(pictures && { pictures }) };
  // A steps thread's box draws no Close: its Done, which the Rune deck draws from `steps`, is its one close (ADR 0278).
  return CLOSABLE_KINDS.includes(item.kind) && item.kind !== KIND_STEPS ? { ...view, close: { confirm: true, ask: closeAsk(item) } } : view;
}

export default ({ reads, query }) => (query.screen === 'thread' ? replyView(reads, query) : null);
