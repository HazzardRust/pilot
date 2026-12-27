/**
 * A view worker that reports whether the next job was already handed to it (deck-view-worker S4): on a job
 * asking for the id `first` it looks for a second job on its port for up to a second, before it answers,
 * and answers `queued` if one was there or `alone` if not; it then answers the second job `next`. The
 * suite's glob runs every file under `deck/test/fixtures` too; on the main thread it does nothing.
 */
import { isMainThread, parentPort, receiveMessageOnPort } from 'node:worker_threads';

if (!isMainThread) {
  parentPort.postMessage({ ready: true });
  const pause = new Int32Array(new SharedArrayBuffer(4));
  parentPort.on('message', ({ asked }) => {
    if (asked?.id !== 'first') return parentPort.postMessage({ text: 'next' });
    let waiting = null;
    for (let beat = 0; waiting === null && beat < 200; beat += 1) {
      waiting = receiveMessageOnPort(parentPort) ?? null;
      if (waiting === null) Atomics.wait(pause, 0, 0, 5);
    }
    parentPort.postMessage({ text: waiting === null ? 'alone' : 'queued' });
    if (waiting !== null) parentPort.postMessage({ text: 'next' });
  });
}
