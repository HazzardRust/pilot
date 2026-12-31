/**
 * A plan's size (build-in-layers spec 10, A5): the grammar of its `Expected size:` line, and the words for its parts.
 * Pure, no I/O. A layer is a whole piece built by one agent, a slice a small part that serves layers (A9).
 */

const SIZE_LINE = /^[ \t]*Expected size:[ \t]*(\d{1,3}(?:,\d{3})+|\d+) changed lines? in (\d+) layers?(?: and (\d+) slices?)?\.?[ \t]*$/m;

/** The size `text` states, `slices` 0 when it names none; null when no line is readable, or it has no line or no layer. */
export function expectedSize(text) {
  const found = SIZE_LINE.exec(String(text ?? ''));
  if (!found) return null;
  const [lines, layers, slices] = [found[1].replaceAll(',', ''), found[2], found[3] ?? 0].map(Number);
  return lines > 0 && layers > 0 ? { lines, layers, slices } : null;
}

const counted = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** `2 layers, 1 slice`: the parts past `layers` are slices, and joined parts leave no more layers than parts. A plan signed before layers has none, and reads `3 slices`. */
export function partsWords({ sliceCount, layers }) {
  if (!Number.isInteger(layers)) return counted(sliceCount, 'slice');
  const slices = sliceCount - layers;
  return `${counted(Math.min(layers, sliceCount), 'layer')}${slices > 0 ? `, ${counted(slices, 'slice')}` : ''}`;
}
