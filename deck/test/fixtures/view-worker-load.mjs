/**
 * A view worker whose load takes `VIEW_LOAD_MS` (deck-in-memory S9), or never ends when that is `never`: it says
 * ready then, and only from there answers each job `built`. The suite's glob runs every file under
 * `deck/test/fixtures` too; on the main thread it does nothing.
 */
import { isMainThread, parentPort } from 'node:worker_threads';

if (!isMainThread) {
  const load = process.env.VIEW_LOAD_MS;
  if (load === 'never') setInterval(() => {}, 1000);
  else {
    setTimeout(() => {
      parentPort.postMessage({ ready: true });
      parentPort.on('message', () => parentPort.postMessage({ text: 'built' }));
    }, Number(load));
  }
}
