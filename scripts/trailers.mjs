/**
 * The one trailer rule (evidence-trailers L3, L4): what a trailer line is, and which keys a
 * slice's recorded lines may carry. The deck checks a `deck_status` call's `trailers` here,
 * and `pilot integrate` reads the same rule, so no recorded line can forge another trailer
 * (`Co-Authored-By`, `Signed-off-by`) on the merge it later reaches as argv.
 */

import { behavioursOf } from './check-slices.mjs';

const SECURITY = 'pilot:security-reviewer';

/** One `Key: value` line, as `pilot integrate --trailer` has always taken it. */
export const TRAILER = /^[A-Za-z][A-Za-z-]*: \S.*$/;

/** The keys a recorded line may carry; `Review` is one review finding's row (code-review-overhaul A5). */
export const RECORDED_KEYS = Object.freeze(['Evidence', 'Reviewed-by', 'Fixes', 'Review']);

/** The longest recorded line, in characters, and the most lines one slice records. */
export const MAX_TRAILER_CHARS = 400;
export const MAX_SLICE_TRAILERS = 24;

/** A control character, a line or paragraph separator, or a format character such as a bidi override. */
const UNPRINTED = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;

/**
 * Why `line` is not a trailer line with one of `keys`, or null when it is: a string of at most
 * `MAX_TRAILER_CHARS` characters, with no control character, on `TRAILER`, its key in `keys`.
 */
export function trailerRefusal(line, keys = RECORDED_KEYS) {
  if (typeof line !== 'string') return 'must be a string, one "Key: value" line';
  if (line.length > MAX_TRAILER_CHARS) return `is longer than ${MAX_TRAILER_CHARS} characters`;
  if (UNPRINTED.test(line)) return 'holds a control character or a line break';
  if (!TRAILER.test(line)) return 'must be one "Key: value" line';
  const key = line.slice(0, line.indexOf(':'));
  if (!keys.includes(key)) return `has the key ${key}, not one of ${keys.join(', ')}`;
  return null;
}

/**
 * Throws when the slice file has a `Reviewers:` line naming `pilot:security-reviewer` and no
 * trailer is that reviewer's `Reviewed-by:`, or its verdict starts `block`: no security verdict,
 * no integration. No slice file: no check.
 */
export function assertSecurityVerdict(sliceFile, trailers) {
  if (!sliceFile) return;
  const { n, text } = sliceFile;
  if (!/^Reviewers:.*\bpilot:security-reviewer\b/m.test(text)) return;
  const prefix = `Reviewed-by: ${SECURITY}: `;
  const verdicts = trailers.map(String).filter((line) => line.startsWith(prefix)).map((line) => line.slice(prefix.length));
  if (!verdicts.length) throw new Error(`${n} names ${SECURITY} and no --trailer "${prefix}<verdict>"`);
  if (verdicts.some((v) => /^block/i.test(v))) throw new Error(`${n}: ${SECURITY}'s verdict is block`);
}

/**
 * Throws naming the first behaviour of the slice file's `## Behaviours` (`behavioursOf`) that no
 * trailer `Evidence: B<k> <kind>: <what was seen>` covers, by number alone: the implementer may
 * raise or swap a kind (spec-first spec 2, 8). Each behaviour is checked by its own number, never
 * by a count. An old `## Tests` slice file has no behaviours and needs no evidence (L5); no slice
 * file: no check.
 */
export function assertEvidence(sliceFile, trailers) {
  if (!sliceFile) return;
  const evidenced = new Set();
  for (const line of trailers.map(String)) {
    const match = /^Evidence: B(\d+) \w+: \S/.exec(line);
    if (match) evidenced.add(Number(match[1]));
  }
  const missing = behavioursOf(sliceFile.text).find(({ n }) => !evidenced.has(n));
  if (missing) throw new Error(`${sliceFile.n}: B${missing.n} has no --trailer "Evidence: B${missing.n} ${missing.kind}: <what was seen>"`);
}
