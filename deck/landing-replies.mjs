/**
 * The pilot's replies on a gate2 whose landing stopped on a conflict (gate2-frees-lane spec 5, L5, L7), and the check
 * that the worktree land kept is still the one it stored. Beside `deck/store-items.mjs`, which calls both inside its
 * one write; the landing itself is started by `deck_reply` in `deck/server-tools.mjs` once the store has taken it.
 */

import fs from 'node:fs';
import path from 'node:path';
import { KIND_GATE2, KIND_REPORT, KIND_TICKET, SIGN_OFF, chosenOf, isOpen } from './items.mjs';
import { landChildOf, landDir } from './land-child.mjs';
import { repoOf, sameRepo } from './runs.mjs';
import { DeckRefusal } from './store-core.mjs';

/** The kinds whose `Resolving` and `Land again` count: the pilot's, and the lander's it spawns for them (lander L2, L9). */
export const LANDING_KINDS = Object.freeze(['pilot', 'lander']);
/** The pilot or the lander taking a conflict, which stops its clock (A1). */
const RESOLVING = /^Resolving\b/;
/** The pilot's or the lander's word that a resolution is committed and the feature lands again. */
export const LAND_AGAIN = /^Land again\b/;
/** The deck's own conflict question's title before its worktree: posted with no author, the title is what names it. */
export const CONFLICT_TITLE = 'Resolve the landing conflict in ';

/**
 * Whether `dir` is `repo` or a directory holding it, whatever its `.git` file says (S9: a crafted parent reads back as a
 * worktree), on real paths, so no junction, 8.3 or `subst` spelling of either slips past. Throws when either is gone.
 */
const holdsRepo = (dir, repo) => {
  const rel = path.relative(fs.realpathSync.native(dir), fs.realpathSync.native(repo));
  return !(rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel));
};

/** Code point ranges that would break a path out of its one line in an agent's brief: controls, zero-width, line and paragraph separators, bidi marks. */
const UNSAFE_RANGES = [[0x00, 0x1f], [0x7f, 0x9f], [0x200b, 0x200f], [0x2028, 0x202e], [0x2066, 0x2069], [0xfeff, 0xfeff]];
const unsafeInBrief = (text) => [...text].some((char) => UNSAFE_RANGES.some(([low, high]) => char.codePointAt(0) >= low && char.codePointAt(0) <= high));

/**
 * `dir` when it is an absolute, linked worktree of the gate2's repository, never the checkout itself nor a dir holding it, because it is
 * handed to an agent as its worktree and land runs again on its word; otherwise undefined.
 */
export function keptWorktree(dir, gate2) {
  // Absolute, already normal, and never a share: everything below reads the disk at it.
  // Nothing `unsafeInBrief` either: it reaches an agent's argv and brief as one line.
  if (typeof dir !== 'string' || !path.isAbsolute(dir) || path.resolve(dir) !== dir || /^[\\/]{2}/.test(dir) || unsafeInBrief(dir)) return undefined;
  const repo = repoOf(gate2.repo) ?? gate2.repo;
  if (!sameRepo(repoOf(dir), repo)) return undefined;
  try {
    if (holdsRepo(dir, repo)) return undefined;
    // A real directory, no link, that the repository names back as its worktree, as `git worktree add` wrote it.
    if (!fs.lstatSync(dir).isDirectory()) return undefined;
    const gitdir = path.resolve(dir, /^gitdir:\s*(.+?)\s*$/m.exec(fs.readFileSync(path.join(dir, '.git'), 'utf8'))[1]);
    return sameRepo(fs.readFileSync(path.join(gitdir, 'gitdir'), 'utf8').trim(), path.join(dir, '.git')) ? dir : undefined;
  } catch {
    return undefined;
  }
}

/** The refusal when the process list that would say whether the last land lives could not be read. */
export const uncheckedLanding = (pid, err) => new DeckRefusal(`landing ${pid} could not be checked (${err?.message ?? err}); nothing run`);

/**
 * A `Resolving` or `Land again` on a gate2, applied to `item.landing` in the caller's write; true when it is one, so
 * the pilot or the lander writes it whoever owns the gate2 (L7). Only theirs (`LANDING_KINDS`): another author's is refused while a conflict stands, and the user's are
 * plain replies that never reach here. `Land again` needs a refused landing: with a conflict, one whose kept worktree still holds (the pilot's or the
 * lander's); without one, the lander's alone, which lands fresh. It leaves it `running` with the conflict cleared, so a second one is refused.
 * `rows` is the process list already read for it (`gateReads`); without it, a living pid reads the list here.
 */
export function landingReply(item, text, kind, at, rows) {
  const again = LAND_AGAIN.test(text);
  if (item.kind !== KIND_GATE2 || !(again || RESOLVING.test(text))) return false;
  const { landing } = item;
  const mayLand = LANDING_KINDS.includes(kind);
  // The lander's Resolving claims any signed gate2, conflict or none (lander L9); `landerDue` no longer reads it (standing-lander A5).
  const claim = !again && kind === 'lander' && chosenOf(item) === SIGN_OFF;
  // Without a conflict another author's words are plain; the pilot's or lander's Land again is still refused below.
  if (!landing?.conflict && !(again && mayLand) && !claim) return false;
  const word = again ? 'Land again' : 'Resolving';
  if (!mayLand) throw new DeckRefusal(`${word} on ${item.id} is the pilot's or the lander's word, not ${kind}'s`);
  if (!again) {
    if (landing?.conflict) landing.conflict.resolving ??= at;
    return true;
  }
  // One land at a time in a land dir: never a second while the first's child lives (never-stuck spec 22).
  if (landing?.pid !== undefined) {
    let held;
    try {
      held = landChildOf(landing, rows && { table: () => rows });
    } catch (err) {
      throw uncheckedLanding(landing.pid, err);
    }
    if (held) throw new DeckRefusal(`landing ${landing.pid} still holds ${landDir(item.id)}; nothing run`);
  }
  // A refusal with no conflict (a red gate, an interrupted landing) is the lander's alone, and lands fresh (lander L7).
  const fresh = landing?.state === 'refused' && !landing.conflict && kind === 'lander';
  if (landing?.state !== 'refused' || (!landing.conflict && !fresh)) {
    throw new DeckRefusal(`${item.id} has no refused landing to land again from (it is ${landing?.state ?? 'not landing'}); nothing run`);
  }
  if (!fresh && keptWorktree(landing.conflict.dir, item) === undefined) {
    throw new DeckRefusal(`${item.id}'s kept worktree ${landing.conflict.dir} is no longer a worktree of ${item.repo}; nothing run`);
  }
  item.landing = { state: 'running', startedAt: at };
  return true;
}

/** An item id as the deck mints it: the look's `firstPrompt` puts it in a session's first prompt, so nothing else gets that far. */
const ITEM_ID = /^itm_[0-9a-f]{12}$/;

/**
 * The signed gate2s in `repo` that wait on a lander, oldest first as the deck lists them (spec 1, 2): signed and open,
 * or landed with their ticket open, since a clean landing resolves the gate2 but only the lander's report closes the
 * ticket. Derived from items, never stored. No claim (standing-lander A5): the one standing lander lands them all, and
 * whether one is live is its record's (`deck/store-landers.mjs`), so a dead lander never holds the queue. Pure.
 */
export function landerDue(items, repo) {
  const list = Array.isArray(items) ? items : [];
  const ticketOpen = (gate) => list.some((item) => item?.kind === KIND_TICKET && item.id === gate.ticket && isOpen(item));
  // The closing report is the tail's last deck act (standing-lander S4 behaviour 6): once it names the ticket, the
  // landing owes the lander nothing, though the ticket waits open on the pilot's findings.
  const reported = (gate) => list.some((item) => item?.kind === KIND_REPORT && item.ticket === gate.ticket);
  // A landing needs the press, and a resolved gate2 has no `chosenOf`, so landed stands for signed.
  const due = (item) => chosenOf(item) === SIGN_OFF || (item.landing?.state === 'landed' && ticketOpen(item) && !reported(item));
  return list
    .filter((item) => item?.kind === KIND_GATE2 && sameRepo(item.repo, repo) && due(item) && ITEM_ID.test(String(item.id)))
    .map((item) => item.id);
}
