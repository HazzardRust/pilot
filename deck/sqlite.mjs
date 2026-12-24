/**
 * The one import of `node:sqlite` (deck-in-memory spec 11). Node 22.13, the floor package.json names, warns
 * that SQLite is experimental as the module loads; that one warning is held back and every other one prints.
 */
const emitWarning = process.emitWarning;
process.emitWarning = function (warning, ...rest) {
  if (rest[0] === 'ExperimentalWarning' && String(warning).startsWith('SQLite ')) return;
  emitWarning.call(this, warning, ...rest);
};
let DatabaseSync;
try {
  ({ DatabaseSync } = process.getBuiltinModule('node:sqlite'));
} finally {
  process.emitWarning = emitWarning;
}

/**
 * What `use` gives, run while no other process is in `exclusively` on `file`, an empty database made for this and
 * left there. The lock is the system's own, so a killed holder's goes with it. Waits up to `wait` ms, then throws.
 */
export function exclusively(file, use, { wait = 30_000 } = {}) {
  const lock = new DatabaseSync(file);
  try {
    lock.exec(`PRAGMA busy_timeout = ${wait}`);
    lock.exec('BEGIN IMMEDIATE');
    return use();
  } finally {
    lock.close();
  }
}

/** A connection to `file`: every commit flushed, a 2 s wait on a lock, and WAL when it may write. */
export function openDatabase(file, { readOnly = false } = {}) {
  const db = new DatabaseSync(file, { readOnly });
  try {
    db.exec('PRAGMA busy_timeout = 2000');
    if (!readOnly) db.exec('PRAGMA journal_mode = WAL');
    db.exec('PRAGMA synchronous = FULL');
  } catch (err) {
    db.close();
    throw err;
  }
  return db;
}
