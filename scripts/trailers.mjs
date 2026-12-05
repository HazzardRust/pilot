/**
 * The one trailer rule (evidence-trailers L3, L4): what a trailer line is, and which keys a
 * slice's recorded lines may carry. The deck checks a `deck_status` call's `trailers` here,
 * and `pilot integrate` reads the same rule, so no recorded line can forge another trailer
 * (`Co-Authored-By`, `Signed-off-by`) on the merge it later reaches as argv.
 */

/** One `Key: value` line, as `pilot integrate --trailer` has always taken it. */
export const TRAILER = /^[A-Za-z][A-Za-z-]*: \S.*$/;

/** The keys a recorded line may carry. */
export const RECORDED_KEYS = Object.freeze(['Evidence', 'Reviewed-by', 'Fixes']);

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
