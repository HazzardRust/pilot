/**
 * The check for personal text in what pilot sends out (private-run-files spec 5; L8, A2): a user folder, a temp
 * folder under one, or a real email address, in a pushed range's added lines and messages or in a PR's text.
 *
 * A hit is named by its kind and place only: a refusal is printed, logged and sometimes posted, so it never repeats
 * the text it found. In prose (documents, messages, PR text) anyone's is a hit; in code only the user's own is. A bare `/tmp/x` names nobody and passes. A scan git cannot run throws, and every caller refuses.
 *
 *   node scripts/personal.mjs <from> [<to>...]   0 clean; 1 with one `<file>:<line> <what>` a hit, 50 at most; 2 unread
 *
 * `<from>` is a commit, or `<remote>/*` for all that remote, where the push goes, is known to hold: nothing for a URL or
 * a remote never fetched. After a commit the remote is origin. An annotated tag among `<to>` has its message read too.
 */

import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { withoutPushCheck } from '../hooks/push-check.js';
import { gitView, tips as branchTips } from './git-view.mjs';
import { firstLine, git as gitAt, gitRaw } from './pilot-branch.mjs';
import { git as gitFed } from './plan-home.mjs';

/** @typedef {{ line: number, what: 'user folder' | 'temp folder' | 'email address' }} Hit */
/** @typedef {{ names: string[], emails: string[] }} Me  the home folder's name and git's `user.email` */
/** @typedef {Hit & { file?: string, commit?: string }} RangeHit  line 0 is the file's own name; `file` never holds personal text */

/** Where a home folder's name starts: `C:\Users\` with any run of slashes, `/c/Users/` in any case, `/Users/`, `/home/`. A web path such as `site.com/Users/` is none. */
const HOME = /(?:[A-Za-z]:[\\/]+[Uu][Ss][Ee][Rr][Ss]|\/[A-Za-z]\/[Uu][Ss][Ee][Rr][Ss]|(?<![\p{L}\p{N}_.~)}>-])\/(?:Users|home))[\\/]+/gu;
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

/** The pieces of `line` that are hits. */
const hitsIn = (line, { kind, me, allowed }) => [...pieces(line, me)].filter((piece) => (kind === 'prose' || piece.own) && !covered(line, piece, allowed));

/**
 * The personal text in `text`, one row a line and kind.
 * @param {{ kind: 'prose' | 'code', me: Me, allowed: string[] }} rules
 * @returns {Hit[]}
 */
export function personalHits(text, rules) {
  return String(text).split('\n').flatMap((line, at) => [...new Set(hitsIn(line, rules).map(({ what }) => what))].map((what) => ({ line: at + 1, what })));
}

/** `name` with each hit in it replaced by its kind, last first so the earlier places hold. */
const masked = (name, rules) => hitsIn(name, rules).sort((a, b) => b.start - a.start)
  .reduce((said, { start, end, what }) => `${said.slice(0, start)}<${what}>${said.slice(end)}`, name);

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

/** A file named by a version, `react@18.md`: no address, though its ending reads as a domain's. */
const VERSIONED = /(@\d[\d.]*)\.(?:md|mdx|markdown|txt|rst|adoc|log|csv)$/i;

/** The one shape of a `from` that names a remote, and of a remote that has refs here: a path or a URL has none. */
const ALL_OF = /^(.*)\/\*$/s;
const REMOTE = /^\w[\w.-]*$/;

/** A file whose bytes are never text, so its blob is not fetched to find out. */
const MEDIA = /\.(?:png|jpe?g|gif|webp|ico|pdf|zip|gz|woff2?|ttf|mp[34]|webm|wasm|exe|dll)$/i;
/** How UTF-16 reads as UTF-8: a byte order mark, then a plain character; or four in a row, each beside a NUL, at the start or soon after the mark. */
const UTF16 = /^\uFFFD\uFFFD(?:[^\0\uFFFD]\0|\0[^\0\uFFFD])|^(?:\uFFFD\uFFFD[^]{0,4000}?)?(?:(?:[\t\n\r -~]\0){4}|(?:\0[\t\n\r -~]){4})/;

/** The lines of a blob git calls binary, by its bytes or by an attribute, where it is text all the same: UTF-16, or no NUL at all. */
function textLines(cwd, blob) {
  if (/^0+$/.test(blob)) return [];
  let said;
  let tooBig;
  try {
    said = gitRaw(cwd, 'cat-file', 'blob', blob); // untrimmed: a blank line at the top counts
  } catch (err) {
    if (err.code !== 'ENOBUFS') throw err;
    [said, tooBig] = [String(err.stdout), err];
  }
  if (said.includes('\0') && !UTF16.test(said)) return [];
  if (tooBig) throw tooBig;
  return said.replaceAll('\0', '').split('\n');
}

/**
 * The personal text in the added lines, the new file names and the messages of every commit in `from..to`, a commit
 * undone later in the range included, since it is pushed too. Left out: a real binary's bytes; the files of an
 * old-style run, whose `docs/design/<slug>/` holds an `architecture.md` or a `run.json` in a branch any remote holds now
 * and finishes the old way; and a message `remote` already holds, which only rewriting history could change. An added
 * line is read whoever holds it, so a slice pushed unread is caught. `from` and `to` may be lists; `remote` is where the
 * push goes, by default the one `from` names, else origin. Throws when git cannot read the range.
 * @returns {RangeHit[]}
 */
export function scanRange(cwd, from, to = 'HEAD', { remote, rules = rulesOf((args) => gitAt(cwd, ...args)) } = {}) {
  const tips = [to].flat();
  const starts = [from].flat();
  const remotes = starts.map((each) => ALL_OF.exec(each)?.[1]).filter((name) => name !== undefined);
  const destination = remote ?? remotes[0] ?? 'origin';
  /** git's words for all `name` holds; none for one with no refs here. */
  const allOf = (name) => (REMOTE.test(name) ? [`--remotes=${name}`] : []);
  // Random, so no message can write a mark of its own and hide the lines after it.
  const mark = `pilot-${randomUUID()}`;
  const log = gitAt(cwd, '-c', 'core.quotePath=false', '-c', 'log.showRoot=true', 'log', '--cc', '--raw', '--no-abbrev', '--full-index', '-U0', '--no-ext-diff', '--no-textconv',
    '--no-color', '--no-relative', '--submodule=short', '--src-prefix=a/', '--dst-prefix=b/', '--no-show-signature', '--encoding=UTF-8',
    `--format=${mark} %H%n%B%n${mark} end`,
    // After `--end-of-options` a revision is never read as an option, and one that does not exist stops git.
    '--not', ...remotes.flatMap(allOf), '--not', '--end-of-options', ...tips, ...starts.filter((each) => !ALL_OF.test(each)).map((each) => `^${each}`), '--');
  const hits = [];
  const look = (text, place, kind) => hits.push(...personalHits(text, { ...rules, kind }).map(({ what }) => ({ ...place, what })));
  const kindOf = (name) => (PROSE.test(name) ? 'prose' : 'code');
  const lookIn = (name, text, at) => look(text, { file: masked(name, { ...rules, kind: kindOf(name) }), line: at }, kindOf(name));
  let commit = '';
  let file = '';
  let names = new Map(); // the commit's files, by their new blob
  let blobs = []; // the file's, each parent's then the new one
  let line = 0; // the number of the next line, of the message or of the file's new side
  let columns = 0; // a hunk's prefix width, one a parent; 0 outside one
  let inMessage = false;
  for (const said of log.split('\n')) {
    if (said.startsWith(mark)) {
      inMessage = !said.endsWith(' end');
      if (inMessage) [commit, line, names] = [said.slice(mark.length + 1), 1, new Map()];
      columns = 0;
    } else if (inMessage) {
      look(said, { commit, line: line++ }, 'prose');
    } else if (columns > 0 && /^[ +\\-]/.test(said)) {
      const prefix = said.slice(0, columns);
      if (/^\++$/.test(prefix)) lookIn(file, said.slice(columns), line);
      if (!/[\\-]/.test(prefix)) line++;
    } else if (said.startsWith('@@')) {
      columns = said.indexOf(' ') - 1;
      line = Number(/ \+(\d+)/.exec(said)[1]);
    } else {
      columns = 0;
      const [, blob, status, paths] = /^:[: 0-9a-f]* ([0-9a-f]+) ([A-Z]+)\d*\t(.*)$/.exec(said) ?? [];
      const named = /^\+\+\+ (?:b\/(.*?)\t?|"b\/(.*)"\t?)$/.exec(said);
      const index = /^index ([0-9a-f,]+)\.\.([0-9a-f]+)/.exec(said);
      if (blob) {
        const name = paths.split('\t').at(-1).replace(/^"(.*)"$/, '$1');
        names.set(blob, name);
        if (/^[ARC]+$/.test(status)) lookIn(name, name.replace(VERSIONED, '$1'), 0); // new to every parent
      } else if (named) file = named[1] ?? named[2];
      else if (index) blobs = [...index[1].split(','), index[2]];
      else if (/^Binary files (?:.* )?differ$/.test(said) && !MEDIA.test(names.get(blobs.at(-1)) ?? '')) {
        const added = textLines(cwd, blobs.at(-1));
        const old = added.length === 0 ? null : new Set(blobs.slice(0, -1).flatMap((each) => textLines(cwd, each)));
        added.forEach((text, at) => old.has(text) || lookIn(names.get(blobs.at(-1)), text, at + 1));
      }
    }
  }
  // Each asked only once there is a hit it could drop, so a clean push costs neither read.
  const unsent = hits.some((hit) => hit.commit) ? new Set(gitAt(cwd, 'rev-list', '--not', ...allOf(destination), '--not', '--end-of-options', ...tips, '--').split('\n')) : null;
  let held; // every remote's branches, latest first, where a live run's folder is soon found
  const isOldRun = (slug) => {
    held ??= [...new Set(gitAt(cwd, 'for-each-ref', '--sort=-committerdate', '--format=%(objectname)', 'refs/remotes/').split('\n').filter(Boolean))];
    // One git over every tip: the hook has seconds, and a repository hundreds of branches.
    const input = held.map((tip) => ['run.json', 'architecture.md'].map((name) => `${tip}:docs/design/${slug}/${name}\n`).join('')).join('');
    return / blob \d+$/m.test(gitFed(cwd, ['cat-file', '--batch-check'], input));
  };
  const old = new Map();
  return hits.filter(({ file: at, commit: sha }) => {
    if (sha) return unsent.has(sha);
    const slug = /^docs\/design\/([^/]+)\//.exec(at)?.[1];
    if (slug === undefined) return true;
    if (!old.has(slug)) old.set(slug, isOldRun(slug));
    return !old.get(slug);
  });
}

/** Origin's default branch: what a feature took from it is old text. */
export const MAIN = 'refs/remotes/origin/HEAD';

const LISTED = 50;

/** What a refusal says of `hits`: each place, 50 at most and how many more, then the command that allows one. */
export function refusal(hits) {
  const rows = hits.slice(0, LISTED).map((hit) => `${hit.file ?? hit.tag ?? `commit ${hit.commit.slice(0, 8)}`}:${hit.line || 'its name'} ${hit.what}`);
  if (hits.length > LISTED) rows.push(`and ${hits.length - LISTED} more`);
  if (hits.some((hit) => hit.commit || hit.tag)) rows.push('In a message, name a path relative to the repository.');
  return [...rows, `take it out. Only the user may say it can be public, by running this themselves: git config --local --add ${ALLOW} '<text>'`].join('\n');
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
 * the commits of `tips` that none of `known` holds, and the `subject` and `trailers` a new commit will carry. `remote`
 * is where it goes; `git` the command's view, whose one read of every branch answers `known`. A `known` ref that does
 * not exist holds nothing, so more is read, never less. Once clean, this process's git no longer runs the push check, so
 * the push that follows is not scanned twice (push-check A5).
 */
export function assertPushClean(cwd, { git = gitView(cwd), remote = 'origin', known, tips = ['HEAD'], subject, trailers = [] }) {
  let hits;
  try {
    const rules = rulesOf((args) => gitAt(cwd, ...args));
    // A commit or `<remote>/*` as it is; a short name is a remote's branch or a local one.
    const held = known.flatMap((ref) => {
      if (ref.endsWith('/*') || /^[0-9a-f]{40,64}$/.test(ref)) return [ref];
      const full = ref.startsWith('refs/') ? [ref] : [`refs/remotes/${ref}`, `refs/heads/${ref}`];
      return full.map((name) => branchTips(git).get(name)).filter(Boolean);
    });
    hits = [...textHits(rules, { subject, trailer: trailers.join('\n') }), ...scanRange(cwd, held, tips, { remote, rules })];
  } catch (err) {
    throw new Error(`what it pushes could not be read for personal text (${firstLine(err)})`);
  }
  if (hits.length > 0) throw new Error(`personal text in what it pushes: ${onOneLine(hits)}; a later commit that takes a line out still sends it`);
  const env = withoutPushCheck(process.env);
  for (const name of Object.keys(process.env)) if (!(name in env)) delete process.env[name];
  Object.assign(process.env, env);
}

/** The hits in the message of each annotated tag among the objects `ids`, a tag of a tag followed; throws for one that leads to no commit, which no log reads. */
function tagHits(cwd, ids) {
  const gitDir = `--git-dir=${gitAt(cwd, 'rev-parse', '--absolute-git-dir')}`; // a hook's may not be the one `cwd` is in
  const rules = rulesOf((args) => gitAt(cwd, ...args));
  const typesOf = (names) => gitFed(cwd, [gitDir, 'cat-file', '--batch-check=%(objecttype)'], `${names.join('\n')}\n`).split('\n');
  const follow = (id, type) => {
    if (type === 'commit') return [];
    if (type !== 'tag') throw new Error(`${id} leads to no commit`);
    const [head, ...body] = gitRaw(cwd, 'cat-file', 'tag', id).split('\n\n');
    const [, object, next, name] = /^object (\S+)\ntype (\S+)\ntag (.*)/.exec(head);
    const said = personalHits(body.join('\n\n'), { ...rules, kind: 'prose' }).map((hit) => ({ tag: `tag ${masked(name, { ...rules, kind: 'prose' })}`, ...hit }));
    return [...said, ...follow(object, next)];
  };
  const types = typesOf(ids);
  return ids.flatMap((id, at) => follow(id, types[at]));
}

function main([from, ...tos]) {
  if (from === undefined) {
    process.stderr.write('usage: node scripts/personal.mjs <from>|<remote>/* [<to>...]\n');
    process.exitCode = 2;
    return;
  }
  try {
    const to = tos.length > 0 ? tos : ['HEAD'];
    const hits = [...tagHits(process.cwd(), to), ...scanRange(process.cwd(), from, to)];
    if (hits.length === 0) return;
    process.stdout.write(`${refusal(hits)}\n`);
    process.exitCode = 1;
  } catch (err) {
    process.stderr.write(`${firstLine(err)}\n`);
    process.exitCode = 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
