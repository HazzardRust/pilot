/** A small job's size, read from git. Its own module so the daemon's gate2 read never loads the command's deck client. */

import { isNeverSmall } from '../deck/small.mjs';
import { pilotBranch } from './pilot-branch.mjs';
import { runRef, runRemote } from './remotes.mjs';
import { linesChanged } from './self-right-bar.mjs';

/** A picture, sound, font or document has no lines to count; any other file git calls binary hides its own. */
const ASSET = /\.(png|jpe?g|gif|webp|avif|ico|icns|bmp|mp3|wav|ogg|m4a|mp4|webm|woff2?|ttf|otf|pdf)$/i;

/**
 * What `head` changes since it left the pilot branch: `{ lines, testLines, binaries, protectedPath?, unread? }`. Never from
 * the base a run record names, which the job's own agent writes. A rename is a removal and an addition, so its old path is seen.
 */
export function sizeOf(git, head) {
  const run = (args) => git(...args);
  const changes = linesChanged(git, git('merge-base', runRef(runRemote(run), pilotBranch(run)), head).trim(), head);
  const uncounted = changes.filter(({ lines }) => Number.isNaN(lines));
  const sum = (test) => changes.filter((change) => change.test === test && !Number.isNaN(change.lines)).reduce((total, { lines }) => total + lines, 0);
  const held = changes.find(({ path }) => isNeverSmall(path));
  const unread = uncounted.find(({ path }) => !ASSET.test(path));
  return { lines: sum(false), testLines: sum(true), binaries: uncounted.length, ...(held && { protectedPath: held.path }), ...(unread && { unread: unread.path }) };
}

/** `sizeOf` for a gate2 at `sha`, which must be the tip `branch` was pushed at: that tip is what lands. */
export function signedSize(git, branch, sha) {
  const at = git('rev-parse', '--verify', '-q', `${sha}^{commit}`).trim();
  const remote = runRemote((args) => git(...args)) === null ? 'refs/heads' : 'refs/remotes/origin';
  let tip = '';
  try {
    tip = git('rev-parse', '--verify', '-q', `${remote}/${branch}^{commit}`).trim();
  } catch { /* not pushed: said below */ }
  if (tip !== at) throw new Error(`${at.slice(0, 7)} is not the tip of ${branch}, ${tip ? tip.slice(0, 7) : 'which is not pushed'}`);
  return sizeOf(git, at);
}
