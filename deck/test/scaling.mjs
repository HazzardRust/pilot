/**
 * pins-remeasured S3, spec 4 (L5): how much longer a function takes on a larger input, a ratio
 * that holds on a slower machine where a wall-clock bound does not.
 */

// Four times the input: a linear scan reads about 4, a quadratic one about 16.
export const GROWTH_LIMIT = 8;

// A scan still under half a second at the larger size is no hang, whatever its ratio: under bursty
// load a linear shape read 34.4x at 9.8 ms, while the quadratic pre-S13 scanner read 4.3 s.
export const GROWTH_FLOOR_MS = 500;

/**
 * Whether a `growthRatio` reading is a scan that grows faster than its input: its ratio is at
 * least GROWTH_LIMIT and its larger size took at least GROWTH_FLOOR_MS.
 *
 * @param {{ ratio: number, ms: [number, number] }} reading
 */
export function scalesBadly({ ratio, ms }) {
  return ratio >= GROWTH_LIMIT && ms[1] >= GROWTH_FLOOR_MS;
}

/**
 * Times `fn` on `make(bytes)` at each of two sizes and returns the larger size's time over the
 * smaller's. Each time is the fastest of `runs` calls on one input: a run the scheduler or the
 * garbage collector interrupts only ever reads slower, so the minimum is the least noisy reading.
 * The runs alternate between the sizes, so the engine optimising `fn` part-way through speeds up
 * both sizes' later runs alike instead of only the larger size's, which would read low.
 *
 * @param {(s: string) => unknown} fn
 * @param {(bytes: number) => string} make
 * @param {{ sizes?: [number, number], runs?: number }} [opts]
 * @returns {{ ratio: number, ms: [number, number] }}
 */
export function growthRatio(fn, make, { sizes = [32768, 131072], runs = 5 } = {}) {
  const inputs = sizes.map(make);
  const ms = /** @type {[number, number]} */ ([Infinity, Infinity]);
  for (let run = 0; run < runs; run++) {
    for (const [i, input] of inputs.entries()) ms[i] = Math.min(ms[i], time(fn, input));
  }
  return { ratio: ms[1] / ms[0], ms };
}

function time(fn, input) {
  const started = process.hrtime.bigint();
  fn(input);
  return Number(process.hrtime.bigint() - started) / 1e6;
}
