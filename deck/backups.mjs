/**
 * The running deck's backups (deck-in-memory A1): `backUpStore` at start and then hourly, each in a process of its own,
 * since the deck keeps the memory of a worker thread after it ends. Apart from `store-back.mjs`, as the store starts no
 * process (ADR 0039).
 */

import { fileURLToPath } from 'node:url';

import { held } from './hold-log.mjs';
import { runProgram } from './run-program.mjs';
import { storeDir } from './store-dir.mjs';
import { textKey } from './store-text.mjs';

const RUN = fileURLToPath(new URL('./backup-run.mjs', import.meta.url));

/**
 * Backs the store in use up now, then every `everyMs` when its deck has changed since. A backup ends with this process;
 * one that fails is said on stderr and tried again the next time. Returns stop(). `start` is a test's seam.
 */
export function startBackups({ everyMs = 3_600_000, start = runProgram } = {}) {
  const dir = storeDir();
  let kept = null;
  let child = null;
  const failed = (why) => console.error(`[deck] the backup was not written: ${why}`);
  const run = () => {
    if (child) return;
    try {
      const key = textKey(dir); // before the read, so a change during it is backed up the next time
      if (key === kept) return;
      child = start(process.execPath, [RUN, dir], { windowsHide: true }, (err, stdout, stderr) => {
        child = null;
        if (err) return failed(stderr.trim() || err.message);
        if (stderr) console.error(stderr.trimEnd()); // a machine.json it set aside, say
        kept = key;
      });
    } catch (err) {
      failed(err.message);
    }
  };
  process.once('exit', () => child?.kill());
  run();
  const timer = setInterval(() => held('timer:backup', run), everyMs);
  timer.unref?.();
  return () => clearInterval(timer);
}
