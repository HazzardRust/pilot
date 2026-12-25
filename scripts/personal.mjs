/**
 * The check for personal text in what pilot sends out (private-run-files spec 5; L8, A2): a user folder, a temp
 * folder under one, or a real email address, in a pushed range's added lines and messages or in a PR's text.
 *
 * A hit is named by its kind and place only: a refusal is printed, logged and sometimes posted, so it never repeats
 * the text it found. In prose (documents, messages, PR text) anyone's is a hit; in code only the user's own is. A bare `/tmp/x` names nobody and passes. A scan git cannot run throws, and every caller refuses.
 *
 *   node scripts/personal.mjs <from> [<to>]   0 clean; 1 with one `<file>:<line> <what>` a hit, 50 at most; 2 unread
 *
 * `<from>` is a commit, or `<remote>/*` for all that remote is known to hold, `*` for all that any is.
 */

import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { firstLine, git as gitAt } from './pilot-branch.mjs';

/** @typedef {{ line: number, what: 'user folder' | 'temp folder' | 'email address' }} Hit */
/** @typedef {{ names: string[], emails: string[] }} Me  the home folder's name and git's `user.email` */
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
/** Names that stand for anyone, or for a machine's own account; any one letter does too. */
const PLACEHOLDERS = new Set(['me', 'you', 'user', 'username', 'yourname', 'your-name', 'your_name', 'name', 'someone', 'public', 'default',
  'root', 'runner', 'runneradmin', 'ubuntu', 'node', 'vscode', 'circleci']);
const isPlaceholder = (name) => /^\p{L}$/u.test(name) || PLACEHOLDERS.has(name.replace(/~\d+$/, '').toLowerCase());
/** An address nobody reads: a reserved example domain (RFC 2606, 6761), a `noreply` one, or git's ssh login. */
const NOBODY = /@(?:[^@]+\.)?(?:example\.(?:com|net|org)|example|test|invalid|localhost)$|^no-?reply@|@users\.noreply\.|^git@/i;

/** The length of the user's own folder name at the start of `rest`, else 0; `flat` as a project folder spells it. */
function ownLength(rest, names, flat) {
  const goesOn = flat ? /^[\p{L}\p{N}_]/u : /^(?:[\p{L}\p{N}_~-]|\.[\p{L}\p{N}])/u;
  const own = names.filter((name) => !isPlaceholder(name)).map((name) => (flat ? name.replace(/[^A-Za-z0-9]/g, '-') : name))
    .find((name) => rest.toLowerCase().startsWith(name.toLowerCase()) && !goesOn.test(rest.slice(name.length)));
  return own?.length ?? 0;
}

/** Each piece of personal text on one line: its kind, where it is, and whether it is the user's own. */
function* pieces(line, me) {
  for (const [start, nameAt, tempAt] of [[HOME, NAME, TEMP], [FLAT_HOME, FLAT_NAME, FLAT_TEMP]]) {
    for (const found of line.matchAll(start)) {
      const nameStart = found.index + found[0].length;
      const rest = line.slice(nameStart, nameStart + 300); // a name and a temp folder, not the rest of a long line
      const own = ownLength(rest, me.names, start === FLAT_HOME);
      const name = nameAt.exec(rest)?.[0].replace(/\.+$/, '') ?? '';
      if (!own && (name === '' || isPlaceholder(name))) continue;
      const length = own || name.length;
      const temp = tempAt.exec(rest.slice(length))?.[0] ?? '';
      yield { what: temp ? 'temp folder' : 'user folder', start: found.index, end: nameStart + length + temp.length, own: own > 0 };
    }
  }
  for (const { 0: text, index } of line.matchAll(MAC_TEMP)) yield { what: 'temp folder', start: index, end: index + text.length, own: false };
  const emails = me.emails.map((email) => email.toLowerCase());
  for (const { 0: text, index } of line.matchAll(EMAIL)) {
    if (!NOBODY.test(text)) yield { what: 'email address', start: index, end: index + text.length, own: emails.includes(text.toLowerCase()) };
  }
}

/** Whether an allowed text on `line` covers the whole of a piece, so a fragment allows nothing. */
function covered(line, { start, end }, allowed) {
  const lower = line.toLowerCase();
  return allowed.some((text) => {
    for (let at = lower.indexOf(text.toLowerCase()); text !== '' && at >= 0; at = lower.indexOf(text.toLowerCase(), at + 1)) {
      if (at <= start && at + text.length >= end) return true;
    }
    return false;
  });
}

/**
 * The personal text in `text`, one row a line and kind.
 * @param {{ kind: 'prose' | 'code', me: Me, allowed: string[] }} rules
 * @returns {Hit[]}
 */
export function personalHits(text, { kind, me, allowed }) {
  return String(text).split('\n').flatMap((line, at) => {
    const found = [...pieces(line, me)].filter((piece) => (kind === 'prose' || piece.own) && !covered(line, piece, allowed));
    return [...new Set(found.map(({ what }) => what))].map((what) => ({ line: at + 1, what }));
  });
}

const ALLOW = 'pilot.allow-text';

/** Whose text it is and what the user allowed, as `personalHits` takes them, in one read; `git` is `(args) => string`. @returns {{ me: Me, allowed: string[] }} */
function rulesOf(git) {
  let said = '';
  try {
    said = git(['config', '-z', '--get-regexp', '^(user\\.email|pilot\\.allow-text)$']);
  } catch (err) {
    if (err.status !== 1) throw err; // 1: neither is set
  }
  const rows = said.split('\0').map((row) => row.split('\n'));
  const valuesOf = (key) => rows.filter(([name]) => name === key).map(([, value]) => value).filter(Boolean);
  return { me: { names: [path.basename(os.homedir())], emails: valuesOf('user.email') }, allowed: valuesOf(ALLOW) };
}

/** A file others read as text; anything else is code, where a colleague's address passes (A2). */
const PROSE = /\.(?:md|mdx|markdown|txt|rst|adoc|org|log|csv)$|(?:^|\/)(?:readme|license|changelog|contributing|authors)$/i;

/** `git log`'s words for what already left: a commit, `<remote>/*`, or `*` for every remote; a remote never fetched reads as every remote. */
function known(cwd, from) {
  if (from === '*') return { remote: '--remotes' };
  const remote = /^([\w][\w.-]*)\/\*$/.exec(from)?.[1];
  if (remote === undefined) return { commit: `^${from}` };
  return { remote: gitAt(cwd, 'for-each-ref', '--count=1', `refs/remotes/${remote}/`) === '' ? '--remotes' : `--remotes=${remote}` };
}

/**
 * The personal text in the added lines and the messages of every commit in `from..to`, a commit undone later in the
 * range included, since it is pushed too. Left out: the files of an old-style run, whose `docs/design/<slug>/` holds an
 * `architecture.md` or a `run.json` and finishes the old way; and a message some remote already holds, which only
 * rewriting history could change. An added line is read whoever holds it, so a slice pushed unread is caught.
 * `from` and `to` may be lists. Throws when git cannot read the range.
 * @returns {RangeHit[]}
 */
export function scanRange(cwd, from, to = 'HEAD', rules = rulesOf((args) => gitAt(cwd, ...args))) {
  const tips = [to].flat();
  const held = [from].flat().map((each) => known(cwd, each));
  // Random, so no message can write a mark of its own and hide the lines after it.
  const mark = `pilot-${randomUUID()}`;
  const log = gitAt(cwd, '-c', 'core.quotePath=false', 'log', '--cc', '-U0', '--no-ext-diff', '--no-textconv',
    '--no-color', '--no-relative', '--submodule=short', '--src-prefix=a/', '--dst-prefix=b/', '--no-show-signature', '--encoding=UTF-8',
    `--format=${mark} %H%n%B%n${mark} end`,
    // After `--end-of-options` a revision is never read as an option, and one that does not exist stops git.
    '--not', ...held.flatMap(({ remote }) => remote ?? []), '--not', '--end-of-options', ...tips, ...held.flatMap(({ commit: sha }) => sha ?? []), '--');
  const hits = [];
  const look = (text, place) => hits.push(...personalHits(text, { ...rules, kind: place.commit || PROSE.test(place.file) ? 'prose' : 'code' }).map(({ what }) => ({ ...place, what })));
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
  // Asked only once there is a hit, so a clean push costs neither read.
  const unsent = hits.some((hit) => hit.commit) ? new Set(gitAt(cwd, 'rev-list', '--not', '--remotes', '--not', '--end-of-options', ...tips, '--').split('\n')) : null;
  const kept = new Map();
  return hits.filter(({ file: at, commit: sha }) => {
    if (sha) return unsent.has(sha);
    const slug = /^docs\/design\/([^/]+)\//.exec(at ?? '')?.[1];
    if (slug === undefined) return true;
    if (!kept.has(slug)) kept.set(slug, tips.every((tip) => gitAt(cwd, 'ls-tree', '--full-tree', '--name-only', tip, '--', `docs/design/${slug}/run.json`, `docs/design/${slug}/architecture.md`) === ''));
    return kept.get(slug);
  });
}

/** Origin's default branch: what a feature took from it is old text. */
export const MAIN = 'refs/remotes/origin/HEAD';

const LISTED = 50;

/** What a refusal says of `hits`: each place, 50 at most and how many more, then the command that allows one. */
export function refusal(hits) {
  const rows = hits.slice(0, LISTED).map((hit) => `${hit.file ?? `commit ${hit.commit.slice(0, 8)}`}:${hit.line} ${hit.what}`);
  if (hits.length > LISTED) rows.push(`and ${hits.length - LISTED} more`);
  if (hits.some((hit) => hit.commit)) rows.push('In a message, name a path relative to the repository.');
  return [...rows, `Take it out; or, if it may be public, allow it: git config --local --add ${ALLOW} '<text>'`].join('\n');
}

/** `refusal` on one line, as every caller prints an error. */
const onOneLine = (hits) => refusal(hits).replaceAll('\n', '; ');

/** The hits in `texts`, `{ <place>: text }`, each prose. */
function textHits(rules, texts) {
  return Object.entries(texts).flatMap(([file, text]) => (text === undefined ? [] : personalHits(text, { ...rules, kind: 'prose' }).map((hit) => ({ file, ...hit }))));
}

/** Throws, naming the place, when a text about to be sent to the host holds personal text. `texts` is `{ <place>: text }`. */
export function assertSendable(git, texts) {
  const hits = textHits(rulesOf(git), texts);
  if (hits.length > 0) throw new Error(`not sent, it holds personal text: ${onOneLine(hits)}`);
}

/**
 * Throws, naming the place, when what a pilot command is about to push holds personal text, or cannot be read for it:
 * the commits of `tips` that none of `known` holds, and the `trailers` a new commit will carry. A `known` ref that
 * does not exist holds nothing, so more is read, never less.
 */
export function assertPushClean(cwd, { known: refs, tips = ['HEAD'], trailers = [] }) {
  let hits;
  try {
    const rules = rulesOf((args) => gitAt(cwd, ...args));
    // One read for them all; a short name is a remote's branch or a local one.
    const full = refs.filter((ref) => !ref.endsWith('/*')).flatMap((ref) => (ref.startsWith('refs/') ? [ref] : [`refs/remotes/${ref}`, `refs/heads/${ref}`]));
    const found = full.length > 0 ? gitAt(cwd, 'for-each-ref', '--format=%(refname)', ...full).split('\n') : [];
    const held = [...refs.filter((ref) => ref.endsWith('/*')), ...full.filter((ref) => found.includes(ref))];
    hits = [...textHits(rules, { trailer: trailers.join('\n') }), ...scanRange(cwd, held, tips, rules)];
  } catch (err) {
    throw new Error(`what it pushes could not be read for personal text (${firstLine(err)})`);
  }
  if (hits.length > 0) throw new Error(`personal text in what it pushes: ${onOneLine(hits)}; a later commit that takes a line out still sends it`);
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
    process.stdout.write(`${refusal(hits)}\n`);
    process.exitCode = 1;
  } catch (err) {
    process.stderr.write(`${firstLine(err)}\n`);
    process.exitCode = 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
