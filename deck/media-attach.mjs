/**
 * An agent attaches a file by its path (deck-media spec 4, 15; E13; A5; ADR 0297). `deck_post` and `deck_reply` take
 * `files: [absolute path]`; the daemon copies each file in through S2's `ingest`, so bytes never cross MCP and an agent's
 * file meets the user's limits. A path is resolved through its links first and attached only when the real file sits
 * under a worktree of the posting repository or a Claude scratchpad under the OS temp folder. A name that may hold a
 * secret is refused. All or nothing: one refused path refuses the post, and the files already copied are removed.
 *
 * The roots guard an agent's mistake, not a hostile one: an agent runs as the user and could copy any file into its
 * scratchpad itself. What the check buys is that a wrong path (a home folder, `.env`) is never put on a thread.
 */

import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { isWindows } from '../hooks/lib/platform.js';
import { MAX_FILES, MediaRefusal, ingest, openMedia, parseMediaUrl } from './media-store.mjs';
import { offMain } from './off-main.mjs';
import { DeckRefusal, listItems } from './store.mjs';

const ID = /^itm_[0-9a-f]{12}$/;
/** `.env*`, `*.pem`, `*.key`, `id_*`, `deck.secret`, `credentials*` (A5), on either the given or the real name. */
const SECRET_NAME = /^(\.env.*|.*\.pem|.*\.key|id_.*|deck\.secret|credentials.*)$/i;
const OUTSIDE = 'only files under this run\'s worktrees or your scratchpad can be attached.';
const WINDOWS = isWindows();

const fold = (p) => (WINDOWS ? p.toLowerCase() : p);
/** Whether `file` is `root` itself or below it; both are real paths. */
const under = (file, root) => {
  const rel = path.relative(fold(root), fold(file));
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
};
const real = (p) => {
  try {
    return fs.realpathSync.native(p);
  } catch {
    return null;
  }
};

/** The real paths of every worktree of `repo` (`git worktree list`), or none when it is not a repository. Called through `offMain`. */
export function worktreesOf(repo) {
  if (typeof repo !== 'string' || !path.isAbsolute(repo)) return [];
  let listed;
  try {
    listed = execFileSync('git', ['-C', repo, 'worktree', 'list', '--porcelain', '-z'], { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
  } catch {
    return [];
  }
  return listed.split('\0').filter((line) => line.startsWith('worktree ')).map((line) => real(line.slice(9))).filter(Boolean);
}

/** A real path under `<os tmpdir>/claude/` with a `scratchpad` folder between that and the file itself. */
function inScratchpad(file) {
  const claude = real(path.join(os.tmpdir(), 'claude'));
  if (!claude || !under(file, claude)) return false;
  return path.relative(claude, file).split(path.sep).slice(0, -1).some((part) => fold(part) === 'scratchpad');
}

/** Each path checked before any is copied: the refusal names its index and why (E13). Returns the real paths. */
async function allowedPaths(paths, repo) {
  if (!Array.isArray(paths)) throw new MediaRefusal(400, 'files is a list of absolute paths.');
  if (paths.length > MAX_FILES) throw new MediaRefusal(400, `A post takes at most ${MAX_FILES} files.`);
  let roots = null;
  const allowed = [];
  for (const [at, given] of paths.entries()) {
    const say = (why) => new MediaRefusal(400, `files[${at}]: ${why}`);
    if (typeof given !== 'string' || !path.isAbsolute(given)) throw say('give the absolute path of a file.');
    // Never stat'd: a UNC or device path makes the OS open an SMB connection, which can send NTLM credentials (as `addDeck`).
    if (/^[\\/]{2}/.test(given)) throw say(OUTSIDE);
    const found = real(given);
    if (found === null) throw say(`${given} does not exist.`);
    if ([given, found].some((name) => SECRET_NAME.test(path.basename(name)))) throw say(`${path.basename(given)} is a name that may hold a secret, so it was not attached.`);
    if (!inScratchpad(found)) {
      roots ??= await offMain('./media-attach.mjs', 'worktreesOf', repo);
      if (!roots.some((root) => under(found, root))) throw say(OUTSIDE);
    }
    if (!fs.statSync(found).isFile()) throw say(`${given} is not a file.`);
    allowed.push(found);
  }
  return allowed;
}

/** Remove what `attachPaths` copied in, file and descriptor, when the post they were for is refused. */
function discard(files) {
  for (const file of files) {
    const at = parseMediaUrl(file.url);
    const found = at && openMedia(at.owner, `${at.id}.${at.ext}`);
    if (!found) continue;
    fs.rmSync(found.path, { force: true });
    fs.rmSync(path.join(path.dirname(found.path), `${file.id}.json`), { force: true });
  }
}

/**
 * Copy each path into `ctx.owner`'s media and return their descriptors, in order. Throws `MediaRefusal` naming the index
 * (E13, E16); on any refusal nothing it copied is left. `ctx.author` is recorded as `by`: never `user`, so an agent's
 * audio or video is held to the recording limits (S2).
 */
export async function attachPaths(paths, ctx) {
  const found = await allowedPaths(paths, ctx.repo);
  const by = typeof ctx.author === 'string' && ctx.author !== '' && ctx.author !== 'user' ? ctx.author : 'pilot';
  const files = [];
  try {
    for (const [at, file] of found.entries()) {
      try {
        files.push(await ingest(ctx.owner, { path: file, name: path.basename(file) }, by));
      } catch (err) {
        if (err instanceof MediaRefusal) throw new MediaRefusal(err.status, `files[${at}]: ${err.said}`);
        throw err;
      }
    }
  } catch (err) {
    discard(files);
    throw err;
  }
  return files;
}

/**
 * `runTool`'s one call: a `deck_post` or `deck_reply` with `files` has them copied in, then `call` runs with their
 * descriptors; a refused call removes them, so a refused post leaves no file. A post's files belong to its ticket, or
 * to the item itself, whose id is minted here and handed to `postItem` as `mediaOwner` (`ownerOf` in `media-route.mjs`).
 */
export async function withFiles(name, args, call) {
  if ((name !== 'deck_post' && name !== 'deck_reply') || args?.files === undefined) return call(args);
  // A post's roots are its caller's repository, stamped by the client; a reply's are its thread's, since none is stamped.
  let owner;
  let repo = args.repo;
  if (name === 'deck_post') owner = ID.test(String(args.ticket)) ? args.ticket : `itm_${crypto.randomBytes(6).toString('hex')}`;
  else {
    const item = listItems().find((each) => each.id === args.id);
    if (!item) throw new DeckRefusal('id must be the item id deck_post gave you');
    owner = ID.test(String(item.ticket)) ? item.ticket : item.id;
    repo = item.repo;
  }
  const files = await attachPaths(args.files, { repo, owner, author: args.author });
  try {
    return await call(name === 'deck_post' ? { ...args, files, mediaOwner: owner } : { ...args, files });
  } catch (err) {
    discard(files);
    throw err;
  }
}
