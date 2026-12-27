/**
 * The process `startBackups` starts for each backup: `node backup-run.mjs <dir>` runs `backUpStore` once, exit 0, or 1
 * with the reason on stderr.
 */
import { backUpStore } from './store-back.mjs';

try {
  backUpStore(process.argv[2]);
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
}
