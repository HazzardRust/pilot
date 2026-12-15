/**
 * A gate2 opens with its plain answer (plain-words spec 1, 2; L2-L4, A7): five labelled parts at line start, in order,
 * with no table line and no `Security:` line before `My read:`, and no jargon token from `Straight answer:` to the
 * first table, `Security:`, `## `, `Verdict:` or `Gate:` line after `My read:`. Text before `Straight answer:` is allowed (L4). Pure: a body in, the gaps out.
 */

import { PLAIN_MAX_CHARS, plainProblems } from '../scripts/pr-overview.mjs';

/** The answer's parts, in the order a gate2 gives them; the plain-words skill names the same five. */
export const ANSWER_PARTS = Object.freeze(['Straight answer:', 'Better:', 'Worse or costlier:', 'How sure:', 'My read:']);

const SHAPE_GAP = `a gate2 opens with its plain answer: ${ANSWER_PARTS.join(', ')}`;

/** At most this many token gaps are named; the rest are counted, so a hostile answer cannot swell the refusal. */
const MAX_TOKEN_GAPS = 5;

const isTableLine = (line) => line.startsWith('|');
const isSecurityLine = (line) => line.startsWith('Security:');
/**
 * A line that ends the answer: a table, the `Security:` line, a `## ` heading, or a short path's `Verdict:` or `Gate:`
 * evidence line, which names its slices and so is checks, not answer.
 */
const endsAnswer = (line) => isTableLine(line) || isSecurityLine(line) || line.startsWith('## ') || line.startsWith('Verdict:') || line.startsWith('Gate:');

/** A quoted token never carries markup or control characters to a page or a terminal that shows the refusal. */
const quoted = (text) => text.replace(/[<>&"'\u0000-\u001f\u007f]/g, '?');

/**
 * A gate2's plain answer, from `Straight answer:` to the line that ends it; null when a part is missing, out of
 * order, or follows a table or `Security:` line.
 */
export function answerOf(body) {
  const lines = String(body).split(/\r?\n/).map((line) => line.trimStart());
  let from = 0;
  const at = [];
  for (const label of ANSWER_PARTS) {
    const found = lines.findIndex((line, i) => i >= from && line.startsWith(label));
    if (found === -1) return null;
    at.push(found);
    from = found + 1;
  }
  const myRead = at.at(-1);
  if (lines.slice(0, myRead).some((line) => isTableLine(line) || isSecurityLine(line))) return null;
  const end = lines.findIndex((line, i) => i > myRead && endsAnswer(line));
  return lines.slice(at[0], end === -1 ? lines.length : end).join('\n');
}

/**
 * The gaps in a gate2's plain answer: one naming the five labels when a part is missing, out of order, or follows a
 * table or `Security:` line; else one per jargon token in the answer, quoted, or one for an answer over
 * `PLAIN_MAX_CHARS`. Crew role names are not jargon here (A7), and the sentence average is the cold read's, not the deck's.
 */
export function gate2AnswerGaps(body) {
  const answer = answerOf(body);
  if (answer === null) return [SHAPE_GAP];
  if (answer.length > PLAIN_MAX_CHARS) return [`a gate2's plain answer is too long: ${answer.length} chars, at most ${PLAIN_MAX_CHARS}`];
  const gaps = plainProblems(answer, [])
    .filter((problem) => problem.rule === 'plain-token')
    .map((problem) => `a gate2's plain answer holds ${quoted(problem.message)}; say it in plain words`);
  return gaps.length > MAX_TOKEN_GAPS ? [...gaps.slice(0, MAX_TOKEN_GAPS), `and ${gaps.length - MAX_TOKEN_GAPS} more jargon tokens in the plain answer`] : gaps;
}
