/**
 * The Hand-offs panel as data (handoff-rate S1): pilot hand-offs per local day, read from the hand-off trace of
 * the store directory the view was read from (`reads.dir`) by `handoffRate`, which caches on the files' size and
 * mtime (L6). Reads with no store directory have no trace, so no hand-offs. One machine-wide panel (A6): the
 * trace has no repository, so the tab chosen does not change it.
 */
import { handoffRate, rateOf } from '../handoff-rate.mjs';

export default ({ reads }) => (typeof reads.dir === 'string' ? handoffRate(reads.dir) : rateOf([]));
