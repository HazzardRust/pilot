/**
 * Whether a crew question's recommended default says what research it rests on (bigger-jobs
 * spec 8, A1, A7; grilling, ADR 0119): one line-start `Research:` line, researched or
 * `Research: none, <skip reason>` with the reason from grilling's skip list. Pure: the body
 * in, the gaps out, so `postItem` refuses before it reads the store.
 */

import { isBlockedTitle } from './blocked-shape.mjs';
import { KIND_QUESTION, authorKind } from './items.mjs';

/** ADR 0119's owners (A7); the auditor, the teacher and the user are not checked. */
const CHECKED = new Set(['pilot', 'architect', 'qa']);
const RESEARCH_LINE = /^ {0,3}Research:[ \t]*(\S[^\n]*)$/gm;
const NONE = /^none[ \t]*(,|$)/i;

/** Grilling's skip list, word for word; a test holds each to the skill's sentence. */
export const SKIP_REASONS = Object.freeze([
  'codebase fact',
  'preference',
  'scope call',
  'decision already locked or covered by an ADR',
  'research already done for it this run',
]);
const SKIPPED = new RegExp(`^none,[ \t]*(?:an? )?(?:${SKIP_REASONS.join('|')})(?![a-z])`, 'i');

const GAP = `a Research: line (Research: <what was read>, <n> sources, favours <option>; or Research: none, <skip reason>, the reason from grilling's skip list: ${SKIP_REASONS.join(', ')})`;

/** The gaps in `body`, `[]` unless `recommended` is set and the author is the pilot, the architect or QA. */
export function questionShapeGaps(body, { recommended, author } = {}) {
  if (recommended === undefined || !CHECKED.has(authorKind(author))) return [];
  const lines = [...body.matchAll(RESEARCH_LINE)].map(([, text]) => text.trim());
  const shaped = lines.some((text) => (NONE.test(text) ? SKIPPED.test(text) : true));
  return shaped ? [] : [GAP];
}

const PROPOSAL_GAP = "a question line (line 1 the ask, with a ?), then one line per decision, the table after (ticket-making's The proposal)";

/** Whose proposals carry the pair (analyst-redesign L2), known by the hook's stamp; an unstamped post is not checked. */
const ANALYSTS = new Set(['problem-analyst', 'opportunity-analyst']);

/** One cause's pair, as the refusal shows it and ticket-making prints it. Its own check passes it. */
export const PAIR_SAMPLE = [
  'Cheapest: trim, export only the rows changed today; 40 s → 12 s; cost 1 slices',
  'Redesign: handles an export like one appended log instead of a fresh file each time; 40 s → 2 s; cost 3 slices',
].join('\n');

const MEASURED = '(?:not tried,[ \\t]*[^;\\s][^;]*|[^;]*[^;\\s][ \\t]*→[ \\t]*[^;\\s][^;]*)';
const COSTED = `;[ \\t]*${MEASURED};[ \\t]*cost[ \\t]+\\d+(?:[-–]\\d+)?[ \\t]+slices?\\.?$`;
const CHEAPEST = new RegExp(`^Cheapest:[ \\t]*(?:trim|repair),[ \\t]*[^;\\s][^;]*${COSTED}`);
const REDESIGN = new RegExp(`^Redesign:[ \\t]*handles [^;]*\\S like [^;]*\\S instead of [^;\\s][^;]*${COSTED}`);
const NONE_FITS = /^Redesign:[ \t]*none fits,[ \t]*\S.* fails:[ \t]*\S/;

const pairGap = (lacks) => `a pair for each cause (${lacks}): a whole Cheapest: line with its whole Redesign: line directly under it (not tried, <why> may stand for the numbers; Redesign: none fits, <shape looked at> fails: <fact> for the second line). Copy these two lines and put in your own:\n${PAIR_SAMPLE}`;

/** What `body` lacks of its pairs, each half whole and beside its other (analyst-redesign spec 1 to 4, E2), or null: its first broken pair's missing half. */
function pairLack(body) {
  const lines = body.split('\n').map((line) => line.trim());
  const isHalf = (line) => /^(?:Cheapest|Redesign):/.test(line);
  const opens = (at) => CHEAPEST.test(lines[at] ?? '');
  const closes = (at) => REDESIGN.test(lines[at] ?? '') || NONE_FITS.test(lines[at] ?? '');
  if (!lines.some(isHalf)) return 'neither line is there';
  const broken = lines.findIndex((line, at) => isHalf(line) && !(opens(at) && closes(at + 1)) && !(closes(at) && opens(at - 1)));
  if (broken === -1) return null;
  return opens(broken) || (lines[broken].startsWith('Redesign:') && !closes(broken))
    ? 'no whole Redesign: line directly under a Cheapest: line'
    : 'no whole Cheapest: line directly above a Redesign: line';
}

/**
 * The gaps in a proposal's `body`: `[]` unless `proposal` is `true`. From any poster, one when its first non-blank line
 * is a table row or holds no `?` (analyst-proposal-shape spec 4, A1, A2); from an analyst, one more when a cause's
 * cheapest fix does not stand beside a redesign (analyst-redesign L3).
 */
export function proposalShapeGaps(body, { proposal, author } = {}) {
  if (proposal !== true) return [];
  const first = body.split('\n').find((line) => line.trim() !== '')?.trim() ?? '';
  const asks = !first.startsWith('|') && first.includes('?');
  const lacks = ANALYSTS.has(authorKind(author)) ? pairLack(body) : null;
  return [...(asks ? [] : [PROPOSAL_GAP]), ...(lacks === null ? [] : [pairGap(lacks)])];
}

/** The costly classes a blocking question may name on its `Bar:` line (blocking-bar spec 1, A2). */
const BAR_CLASSES = Object.freeze(['schema', 'trust', 'api', 'data']);
const BAR_LINE = new RegExp(`^ {0,3}Bar:[ \\t]*(?:${BAR_CLASSES.join('|')})[ \\t]*[—:-][ \\t]*\\S`, 'im');
const BAR_GAP = `a Bar: line (Bar: <${BAR_CLASSES.join('|')}> — <why no safe assumption>); else post it plain with recommended; the deck takes it at 20 min`;

/**
 * The gaps in a blocking question's `body` (blocking-bar spec 1, L1, L2): `[]` unless it is a question marked
 * blocking by a stamped author (`''`, a plain main session, counts), and not a `Blocked:` step from the pilot, the one
 * stamped poster that hand-posts one (agents/pilot.md); the hook posts unstamped. Any other stamped poster titling a
 * question `Blocked:` is held to the bar, or it could post a costly ask the deck skips at 20 min (SEC-F1).
 * Wider than `questionShapeGaps`: no other stamped poster is exempt; an unstamped post is the hook's or the user's.
 */
export function barGaps(body, { kind, blocking, title, author } = {}) {
  if (kind !== KIND_QUESTION || blocking !== true || author === undefined) return [];
  if (isBlockedTitle(title) && author === 'pilot:pilot') return [];
  return BAR_LINE.test(body) ? [] : [BAR_GAP];
}
