/**
 * The Hand-offs panel as data (handoff-rate S1): pilot hand-offs per local day, read from the store directory's
 * hand-off trace by `handoffRate`, which caches on the files' size and mtime (L6). One machine-wide panel (A6):
 * the trace has no repository, so the tab chosen does not change it.
 */
import { handoffRate } from '../handoff-rate.mjs';
import { storeDir } from '../store-dir.mjs';

export default () => handoffRate(storeDir());
