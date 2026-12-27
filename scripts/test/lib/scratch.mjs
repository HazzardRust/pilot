import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** A directory of the test's own, removed when it ends. */
export function scratch(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-scratch-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
