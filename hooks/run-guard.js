#!/usr/bin/env node
/**
 * A call that names the user's deck key, or posts to the deck's `/run`, is refused (run-from-deck spec 5, L2) when it is
 * a pilot lane's, or any helper's in the pilot's own session, `Explore` say. A plain session and its helpers pass.
 *
 * Runs on PreToolUse for Bash, PowerShell, Read and Grep. It reads the call's words and opens nothing. The key is
 * `deck.secret`, or `deck-open.html`, which holds it. A store is `~/.claude/pilot`, or the one this session's
 * `PILOT_DECK_DIR` names; a scratch deck's folder and port are neither, so they pass.
 *
 * It stops an agent that goes straight for the key, not one that hides the path. A script that builds it, the deck's own
 * code, a shell's copy or search of the whole folder and a wildcard in a folder's name all get past, so this does not
 * make a faked press impossible. Every error lets the call run.
 */

'use strict';

const os = require('os');
const { readStdin } = require('./lib/stdin.js');

const DECK_PORT = 4321; // `lib/deck.js` has it too, but loading that on every call costs more than this line
const KEY_FILES = ['deck.secret', 'deck-open.html'];
const KEY_START = /^(?:deck\.secret|deck-open\.html)(?![\w-])/;
/** What stands before a folder that a call moves to, or keeps in a variable. */
const MOVES = /(?:^|[\s;|&({])(?:cd|chdir|pushd|push-location|set-location|sl)\s[^;|&\n]*$|=\s*(?:\(?join-path\s[^;|&\n]*|[^\s;|&]*)$/;
/** A search and its pattern, which is no file; none where an option names the files or holds the pattern. */
const SEARCH = /(?<![\w./-])(?:grep|rg|findstr|select-string|sls)(?:\s+-(?!(?:(?:literal)?path|lp|-include|g|-glob|-regexp|-file)\b)[\w-]+(?:=[^\s;|&]*)?)*\s+(?!-)[^\s;|&]+/g;
/** What makes a request, for an address whose port and path stand apart. */
const REQUEST = /curl|wget|fetch|http|request|invoke-|iwr|irm|post/i;
/** One name in a path, a `{a,b}` kept whole. */
const SEGMENT = /(?:\{[^{}\s]*\}|[^\s;|&<>(),/])+/y;

/** `text` with one spelling per path: no quotes (a blank word is `_`), forward slashes, lower case, no drive, no `.` or `..` step. */
function plain(text) {
  let out = text.replace(/(?<=\s)(?:"\s{0,9}"|'\s{0,9}')(?=\s)/g, '_').replace(/["'`]/g, '').replace(/\\/g, '/').toLowerCase().replace(/\/{2,}/g, '/')
    .replace(/(?<![\w/])(?:[a-z]:|(?:\/mnt)?\/[a-z](?=\/))\//g, '/').replace(/\/(?:\.\/)+/g, '/');
  for (let steps = 0; steps < 20 && out.includes('/../'); steps++) out = out.replace(/\/(?!\.\.\/)[^/\s]+\/\.\.(?=\/)/g, '');
  return out;
}

/** Whether a file name or glob names a key file. */
function namesKey(segment) {
  if (KEY_START.test(segment)) return true;
  if (!/[*?[{]/.test(segment)) return false;
  const glob = segment.replace(/[.+^$()|\\]/g, '\\$&').replace(/\*+/g, '.*').replace(/\?/g, '.').replace(/\[[^\]]*\]/g, '.')
    .replace(/\{([^{}]*)\}/g, (_all, names) => `(?:${names.replace(/,/g, '|')})`);
  try {
    return KEY_FILES.some((file) => new RegExp(`^${glob}$`).test(file));
  } catch (_err) {
    return false; // half a bracket is no glob
  }
}

/** Whether the `.claude` at `at` is another home's: its path is written out from the root and is not the user's. */
function isElsewhere(text, at, home) {
  const before = text.slice(Math.max(0, at - 300), at);
  const prefix = /[^\s;|&<>(),=@]*$/.exec(before)[0];
  return prefix[0] === '/' && before[before.length - prefix.length - 1] !== ')' && !prefix.endsWith(`${home}/`);
}

/** Where `words` names a key file with no folder, or under `pilot/` or a variable, as a call does once it is in the store. */
function keyAlone(words) {
  const files = words.replace(SEARCH, (search) => ' '.repeat(search.length));
  return [...files.matchAll(/[^\s;|&<>()=,]+/g)].filter(({ 0: word }) => {
    const name = word.replace(/^(?:\.\/|pilot\/|\$\{?[\w:]+\}?\/)+/, '');
    return !/^\*+$/.test(name) && namesKey(name);
  }).map((m) => m.index);
}

/** Whether `text` names a key file in one of the user's stores. */
function reachesKey(text, env) {
  const own = env.PILOT_DECK_DIR && plain(env.PILOT_DECK_DIR).replace(/\/$/, '');
  const home = plain(os.homedir());
  let words = plain(text);
  if (own && !/pilot_deck_dir\s*=/.test(words)) words = words.replace(/\$\{?(?:env:)?pilot_deck_dir\}?/g, () => own);
  const folders = [...words.matchAll(/\.claude(?:\/pilot)?(?![\w.-])/g)].filter((m) => !isElsewhere(words, m.index, home))
    .map((m) => ({ start: m.index, end: m.index + m[0].length, store: m[0].endsWith('pilot') }));
  for (let at = own ? words.indexOf(own) : -1; at >= 0; at = words.indexOf(own, at + 1)) folders.push({ start: at, end: at + own.length, store: true });
  const alone = folders.length > 0 ? keyAlone(words) : [];
  return folders.some(({ start, end, store }) => {
    SEGMENT.lastIndex = end + 1;
    const next = words[end] === '/' && SEGMENT.exec(words);
    if (!next) { // the folder itself, then the file: after a `cd`, or in one command, as `find` and `Join-Path` take them
      const file = alone.find((at) => at > end);
      return file !== undefined && (MOVES.test(words.slice(Math.max(0, start - 300), start)) || !/[;&\n]/.test(words.slice(end, file)));
    }
    return store && words[end + 1 + next[0].length] !== '/' && namesKey(next[0]);
  });
}

/** Whether `command` asks the user's deck for `/run` or `/run/stop`, the address whole or its port and path apart. */
function pressesRun(command, env) {
  const path = '/+run(?:/stop)?/?(?![\\w./-])';
  return [DECK_PORT, Number(env.PILOT_DECK_PORT)].some((port) => port > 0 && (new RegExp(`(?<!\\d)${port}${path}`, 'i').test(command) ||
    (new RegExp(`(?<!\\d)${port}(?!\\d)`).test(command) && REQUEST.test(command) &&
      new RegExp(`(?:\\$\\{?(?:env:)?\\w+\\}?|[)"'\`])${path}`, 'i').test(command))));
}

/** The words of a call that can name a path: a shell's command, Read's file, Grep's folder and glob but not its pattern. */
function wordsOf({ tool_name: tool, tool_input: input }) {
  const text = (value) => (typeof value === 'string' ? value : '');
  if (tool === 'Bash' || tool === 'PowerShell') return text(input.command);
  if (tool === 'Read') return text(input.file_path);
  if (tool !== 'Grep') return '';
  const globs = text(input.glob).split(/[\s,]+(?![^{]*\})/).filter((glob) => glob && glob[0] !== '!').map((glob) => glob.replace(/^(?:\*\*)?\//, ''));
  if (input.output_mode === 'content' && globs.length === 0) globs.push('*'); // it would print any file there
  return [text(input.path), ...globs, ...globs.map((glob) => `${text(input.path)}/${glob}`)].join(' ');
}

const isLane = (type) => typeof type === 'string' && (type === 'pilot' || type.startsWith('pilot:'));

/** Whether a call is a helper's in the pilot's own session, whatever the helper's type. */
const isPilotHelper = (payload, env) => Boolean(payload.agent_id) && ['pilot', 'pilot:pilot'].includes(env.CLAUDE_CODE_AGENT);

const INSTEAD = 'For a command you cannot run yourself, post a Run card on the deck and let the user press Run; to test the deck, ' +
  'use `pilot deck --scratch`, whose own key and port are yours. This is not a blocked step: post none and carry on.';

/** Why a pilot lane's or its session's helper's call is refused, else null. */
function verdict(payload, env = process.env) {
  if (!payload || !payload.tool_input || !(isLane(payload.agent_type) || isPilotHelper(payload, env))) return null;
  const words = wordsOf(payload);
  if (!words) return null;
  if (reachesKey(typeof payload.cwd === 'string' ? `cd ${payload.cwd} ; ${words}` : words, env)) {
    return { deny: `This call names the key of the user's own deck (${KEY_FILES.join(' or ')}), which is the user's alone. ${INSTEAD}` };
  }
  if ('command' in payload.tool_input && pressesRun(words, env)) {
    return { deny: `This call goes to Run on the user's own deck, and only the user presses Run. ${INSTEAD}` };
  }
  return null;
}

async function main() {
  try {
    const refused = verdict(JSON.parse(await readStdin()));
    if (refused) {
      process.stdout.write(JSON.stringify({
        hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: refused.deny },
      }));
    }
  } catch (_err) {
    // A payload it cannot read lets the call run.
  }
}

module.exports = { verdict };

if (require.main === module) main();
