/**
 * A view worker with canned answers (deck-view-worker fix round): a job asking for the id `needs-writer` is
 * answered `needsWriter` every time, any other id with `{ error: 'boom' }`. The suite's glob runs every file
 * under `deck/test/fixtures` too; on the main thread it does nothing.
 */
import { isMainThread, parentPort } from 'node:worker_threads';

if (!isMainThread) {
  parentPort.postMessage({ ready: true });
  parentPort.on('message', ({ asked }) => {
    parentPort.postMessage(asked?.id === 'needs-writer' ? { error: 'needs a writer', needsWriter: true } : { error: 'boom' });
  });
}
