/** A small job's size, read from git. Its own module so the daemon's gate2 read never loads the command's deck client. */

import { isNeverSmall } from '../deck/small.mjs';
import { linesChanged } from './self-right-bar.mjs';

/**
 * What `head` changes since it left `base`: `{ lines, testLines, binaries, protectedPath? }`. A rename is a removal and
 * an addition, so its old path is seen; a file git calls binary has no lines, and is counted as one.
 */
export function sizeOf(git, base, head) {
  if (typeof base !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(base) || base.includes('..')) throw new Error('its run record names no base');
  const changes = linesChanged(git, git('merge-base', base, head).trim(), head);
  const sum = (test) => changes.filter((change) => change.test === test && !Number.isNaN(change.lines)).reduce((total, { lines }) => total + lines, 0);
  const held = changes.find(({ path }) => isNeverSmall(path));
  return { lines: sum(false), testLines: sum(true), binaries: changes.filter(({ lines }) => Number.isNaN(lines)).length, ...(held && { protectedPath: held.path }) };
}
