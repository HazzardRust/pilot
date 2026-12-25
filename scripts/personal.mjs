/**
 * The check for personal text in what pilot sends out (private-run-files spec 5; L8, A2): a user folder, a temp
 * folder under one, or a real email address, in a pushed range's added lines and messages or in a PR's text.
 *
 * A hit is named by its kind and place only: a refusal is printed, logged and sometimes posted, so it never repeats
 * the text it found. A bare `/tmp/x` names nobody and passes. A scan git cannot run throws, and every caller refuses.
 *
 *   node scripts/personal.mjs <from> [<to>]   0 clean; 1 with one `<file>:<line> <what>` a hit, 50 at most; 2 unread
 *
 * `<from>` is a commit, or `<remote>/*` for all that remote is known to hold.
 */

import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { firstLine, git as gitAt } from './pilot-branch.mjs';

/** @typedef {{ line: number, what: 'user folder' | 'temp folder' | 'email address' }} Hit */
/** @typedef {Hit & { file?: string, commit?: string }} RangeHit */

/** Where a home folder's name starts: `C:\Users\` with any run of slashes, `/c/Users/`, `/Users/`, `/home/`. A web path such as `site.com/Users/` is none. */
const HOME = /(?:[A-Za-z]:[\\/]+[Uu][Ss][Ee][Rr][Ss]|\/[A-Za-z]\/Users|(?<![\p{L}\p{N}_.~)}>-])\/(?:Users|home))[\\/]+/gu;
/** The same folder as Claude Code names a project by it: `C--Users-<name>-`, `/-home-<name>-`. */
const FLAT_HOME = /(?:\b[A-Za-z]--Users|(?<=[\\/])-(?:Users|home))-/gu;
const NAME = /^[\p{L}\p{N}_][\p{L}\p{N}_.~-]*/u;
const FLAT_NAME = /^[\p{L}\p{N}_]+/u;
const TEMP = /^[\\/]+AppData[\\/]+Local[\\/]+Temp(?![\p{L}\p{N}_])/iu;
const FLAT_TEMP = /^-AppData-Local-Temp(?![\p{L}\p{N}_])/iu;
/** macOS's own per-user temp folder. */
const MAC_TEMP = /\/var\/folders\/[\w+]{2}\/[\w+]{8,}/g;
/** The lookbehind starts a match only where a run of these characters starts, so a long line costs one pass. */
const EMAIL = /(?<![\p{L}\p{N}_.+-])[\p{L}\p{N}_.+-]+@[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)*\.\p{L}{2,}/gu;

/** Each home folder on one line. */
function* folders(line) {
  for (const [start, nameAt, tempAt] of [[HOME, NAME, TEMP], [FLAT_HOME, FLAT_NAME, FLAT_TEMP]]) {
    for (const found of line.matchAll(start)) {
      const rest = line.slice(found.index + found[0].length);
      const name = nameAt.exec(rest)?.[0].replace(/\.+$/, '');
      if (name) yield { name, what: tempAt.test(rest.slice(name.length)) ? 'temp folder' : 'user folder' };
    }
  }
}

/** The kinds of personal text on one line, each once. */
function kindsOn(line) {
  const found = new Set();
  for (const { what } of folders(line)) found.add(what);
  if (line.search(MAC_TEMP) >= 0) found.add('temp folder');
  if (line.search(EMAIL) >= 0) found.add('email address');
  return found;
}

/** The personal text in `text`, one row a line and kind. @returns {Hit[]} */
export function personalHits(text) {
  return String(text).split('\n').flatMap((line, at) => [...kindsOn(line)].map((what) => ({ line: at + 1, what })));
}

/** The commit `rev` names, as its sha, so no revision reaches `git log` as an option. */
const commitOf = (cwd, rev) => gitAt(cwd, 'rev-parse', '--verify', '--end-of-options', `${rev}^{commit}`);

/** `git log`'s words for what already left: a commit, or `<remote>/*`; a remote never fetched reads as every remote. */
function known(cwd, from) {
  const remote = /^([\w][\w.-]*)\/\*$/.exec(from)?.[1];
  if (remote === undefined) return commitOf(cwd, from);
  return gitAt(cwd, 'for-each-ref', '--count=1', `refs/remotes/${remote}/`) === '' ? '--remotes' : `--remotes=${remote}`;
}

/**
 * The personal text in the added lines and the messages of every commit in `from..to`, a commit undone later in the
 * range included, since it is pushed too. `from` may be a list. Throws when git cannot read the range.
 * @returns {RangeHit[]}
 */
export function scanRange(cwd, from, to = 'HEAD') {
  // Random, so no message can write a mark of its own and hide the lines after it.
  const mark = `pilot-${randomUUID()}`;
  const log = gitAt(cwd, '-c', 'core.quotePath=false', 'log', '--cc', '-U0', '--no-ext-diff', '--no-textconv',
    '--no-color', '--no-relative', '--submodule=short', '--src-prefix=a/', '--dst-prefix=b/', '--no-show-signature', '--encoding=UTF-8',
    `--format=${mark} %H%n%B%n${mark} end`, commitOf(cwd, to), '--not', ...[from].flat().map((each) => known(cwd, each)), '--');
  const hits = [];
  const look = (text, place) => hits.push(...personalHits(text).map(({ what }) => ({ ...place, what })));
  let commit = '';
  let file = '';
  let line = 0; // the number of the next line, of the message or of the file's new side
  let columns = 0; // a hunk's prefix width, one a parent; 0 outside one
  let inMessage = false;
  for (const said of log.split('\n')) {
    if (said.startsWith(mark)) {
      inMessage = !said.endsWith(' end');
      if (inMessage) [commit, line] = [said.slice(mark.length + 1), 1];
      columns = 0;
    } else if (inMessage) {
      look(said, { commit, line: line++ });
    } else if (columns > 0 && /^[ +\\-]/.test(said)) {
      const prefix = said.slice(0, columns);
      if (/^\++$/.test(prefix)) look(said.slice(columns), { file, line });
      if (!/[\\-]/.test(prefix)) line++;
    } else if (said.startsWith('@@')) {
      columns = said.indexOf(' ') - 1;
      line = Number(/ \+(\d+)/.exec(said)[1]);
    } else {
      columns = 0;
      const named = /^\+\+\+ (?:b\/(.*?)\t?|"b\/(.*)"\t?)$/.exec(said);
      if (named) file = named[1] ?? named[2];
    }
  }
  return hits;
}

const LISTED = 50;

/** The lines that name `hits`, 50 at most and how many more. */
export function hitLines(hits) {
  const rows = hits.slice(0, LISTED).map((hit) => `${hit.file ?? `commit ${hit.commit.slice(0, 8)}`}:${hit.line} ${hit.what}`);
  return hits.length > LISTED ? [...rows, `and ${hits.length - LISTED} more`] : rows;
}

/** Throws, naming the place, when a text about to be sent to the host holds personal text. `texts` is `{ <place>: text }`. */
export function assertSendable(texts) {
  const hits = Object.entries(texts).flatMap(([file, text]) => (text === undefined ? [] : personalHits(text).map((hit) => ({ file, ...hit }))));
  if (hits.length > 0) throw new Error(`not sent, it holds personal text: ${hitLines(hits).join(', ')}`);
}

function main([from, to]) {
  if (from === undefined) {
    process.stderr.write('usage: node scripts/personal.mjs <from>|<remote>/* [<to>]\n');
    process.exitCode = 2;
    return;
  }
  try {
    const hits = scanRange(process.cwd(), from, to);
    if (hits.length === 0) return;
    process.stdout.write(`${hitLines(hits).join('\n')}\n`);
    process.exitCode = 1;
  } catch (err) {
    process.stderr.write(`${firstLine(err)}\n`);
    process.exitCode = 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
