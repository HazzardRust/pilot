/** The bypass-opt-in tests' shared fixture: temp directories, real repositories and the opt-in file under a temp home. */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { BYPASS_FILE } from '../bypass.mjs';

/** A temp directory of the test's own, removed after it. */
export const aTemp = (t, prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};

/** A real git repository with `sub/deeper` inside it, removed after the test. */
export const aRepo = (t) => {
  const dir = aTemp(t, 'pilot-bypass-repo-');
  const init = spawnSync('git', ['init', '-q', dir], { encoding: 'utf8', windowsHide: true });
  assert.equal(init.status, 0, init.stderr);
  fs.mkdirSync(path.join(dir, 'sub', 'deeper'), { recursive: true });
  return dir;
};

/** The opt-in file under `home`. */
export const theFile = (home) => path.join(home, '.claude', 'pilot', BYPASS_FILE);

/** The file's content hash, or `absent`. */
export const sha = (file) => (fs.existsSync(file) ? crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') : 'absent');
