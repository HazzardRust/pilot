/**
 * Text from a peer or a caller, made safe to print: control and C1 characters and runs of
 * whitespace become one space, so it cannot add a log line or move a terminal's cursor.
 * `max` caps the length when a line must stay short: a cut ends in `…`, never inside a surrogate
 * pair, since Rune's JSON reader refuses the whole view for half of one.
 */
export function oneLine(text, max = Infinity) {
  // eslint-disable-next-line no-control-regex
  const line = String(text).replace(/[\s\x00-\x1f\x7f-\x9f]+/g, ' ').trim();
  return line.length <= max ? line : `${line.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, '').trimEnd()}…`;
}
