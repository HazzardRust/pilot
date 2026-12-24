/**
 * The entry of `offMain`'s worker (deck-never-blocks L1): loads the named module, runs the named function once
 * and answers `{ value }`, `{ error }` or `{ refusal }`. A refusal is told by its name, so this thread loads no
 * store for a job that needs none; main makes it a `DeckRefusal` again, a class a structured clone would lose.
 */
import { parentPort, workerData } from 'node:worker_threads';

const { file, fn, args } = workerData;

try {
  const job = await import(new URL(file, import.meta.url));
  parentPort.postMessage({ value: job[fn](...args) });
} catch (err) {
  if (err?.name === 'DeckRefusal') parentPort.postMessage({ refusal: { message: err.message, status: err.status } });
  else parentPort.postMessage({ error: err instanceof Error ? err.message : String(err) });
}
