/**
 * Whether a review walkthrough is a look rather than a script (walkthrough-taste spec 2, L2–L6,
 * ADR 0090; fewest-user-steps A3, A4): no step may ask the user to run a command, and the body
 * names the url's address so it can say what it is. Pure: the steps in, the gaps out,
 * so `postItem` refuses before it reads the store. No step count is checked (L6). The body is
 * capped in lines, not characters, its `Differs:` lines aside (short-by-default spec 3, L3; picture-first spec 8): the checks table goes in the PR's QA comment,
 * unless `longer` says in one line why it needs more room (L3, overridden on itm_03d153719048).
 * `runs.mjs` reads its Human-step rule here too (`humanStepGap`, fewest-user-steps A8).
 */

import { KIND_WALKTHROUGH, authorKind, stepParts } from './items.mjs';

const COMMANDS = ['npm', 'npx', 'node', 'pilot', 'git', 'gh', 'curl', 'cd', 'set', 'export', 'bash', 'sh', 'pwsh', 'powershell', 'python', 'pip', 'grep', 'cat', 'ls', 'rg'];
const CODE_SPAN = /`([^`\n]+)`/g;
const SPAN_PREFIX = /^(\$env:|\$|\.\/|\.\\)/;
const ENV_ASSIGNMENT = /(?<![\w$:])([A-Z][A-Z0-9_]*=)\S/;
// `pilot:` (a colon) is a name, `pilot ` (a space) a command; case matters, so "Set the theme" is prose.
// An optional action label first, so `Check: grep -o x` is still a command and `Note: cat photos` prose.
const LEADING_COMMAND = new RegExp(`^(?:(?:Check|Run|Try|Verify|Type|Then): )?((?:${COMMANDS.join('|')}) .*)`);

/** The word that makes a code span in `text` a command, or null. */
function spanCommandWord(text) {
  for (const [, span] of text.matchAll(CODE_SPAN)) {
    const code = span.trim();
    const first = code.split(/\s+/)[0];
    if (COMMANDS.includes(first)) return first;
    const prefix = SPAN_PREFIX.exec(code);
    if (prefix) return prefix[1];
  }
  return null;
}

/** The word that makes `half` a command, or null. Never the half's text (L5). */
function commandWord(half, isInstruction) {
  const spanned = spanCommandWord(half);
  if (spanned) return spanned;
  const assignment = ENV_ASSIGNMENT.exec(half);
  if (assignment) return assignment[1];
  if (half.includes('$env:')) return '$env:';
  const leading = isInstruction ? LEADING_COMMAND.exec(half) : null;
  if (leading) return leading[1].split(' ')[0];
  if (half.includes('&&')) return '&&';
  return null;
}

/** A step's instruction when it is itself a command outside any code span, its label dropped; else null. */
export function bareCommand(step) {
  return LEADING_COMMAND.exec(stepParts(step).instruction)?.[1] ?? null;
}

/** The shells a Human step may name before its spanned command (fewest-user-steps A8). */
const SHELL_WORDS = ['PowerShell', 'pwsh', 'cmd', 'Git Bash', 'bash', 'WSL', 'sh'];
const SHELL_NAMED = new RegExp(`(?<![\\w-])(?:${SHELL_WORDS.join('|')})(?![\\w-])`, 'i');
const SHELL_LEAD = /^In [^:,`]{1,30}[:,]\s*/; // `In PowerShell: ` before the command, so a bare one after it is still bare
const RUN_LEAD = /^(?:then,? )?run\s+/i; // `Run node x`, `Then run git push`: an imperative before a bare command, still bare
const LIST_MARKER =/^\s*(?:[-*+]|\d+[.)])\s+/;
const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})(.*)$/;

/**
 * Why a wizard stage's body cannot be copied whole into a named shell (fewest-user-steps spec 8, A9): a line
 * outside a fence that `bareCommand` reads as a command, a list marker dropped first, and a fence whose info
 * string names no shell. Each gap names its 1-based line and the command word, never the line (L5); [] when fenced.
 */
export function unfencedGaps(body) {
  const gaps = [];
  let fence = null; // the open fence's marker, its closing line the same character at least as long
  String(body ?? '').split(/\r\n|[\r\n]/).forEach((line, index) => {
    const marker = FENCE_OPEN.exec(line);
    if (fence !== null) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && marker[2].trim() === '') fence = null;
      return;
    }
    if (marker) {
      fence = marker[1];
      if (marker[2].trim() === '') gaps.push(`line ${index + 1} opens a fence naming no shell: write its shell after the backticks, as \`\`\`powershell`);
      return;
    }
    const command = bareCommand(line.replace(LIST_MARKER, '').replace(RUN_LEAD, ''));
    if (command !== null) gaps.push(`line ${index + 1} is a command outside a fenced block (\`${command.split(' ')[0]}\`): fence it, its shell as the info string`);
  });
  return gaps;
}

/**
 * Why a Human step's command cannot be copied into a named shell (fewest-user-steps A8), or null: it is a bare
 * command, or its code span is one with no shell word outside the spans. A non-string is left for the caller.
 */
export function humanStepGap(step) {
  if (typeof step !== 'string') return null;
  const bare = bareCommand(step.trim().replace(SHELL_LEAD, '').replace(RUN_LEAD, ''));
  if (bare !== null) return `step is a command outside a code span (\`${bare.split(' ')[0]}\`): write it as In PowerShell: \`…\``;
  const word = spanCommandWord(step);
  if (word === null || SHELL_NAMED.test(step.replace(CODE_SPAN, ' '))) return null;
  return `step names no shell for \`${word}\`: write it as In PowerShell: \`…\``;
}

/** The word that makes a step a command, its instruction read first, or null: the one rule QA's refusal, the shell check and the prefix line use. */
export function stepCommandWord(step) {
  const { instruction, result } = stepParts(step);
  return commandWord(instruction, true) ?? commandWord(result ?? '', false);
}

/**
 * Whether a walkthrough is a review the user looks at, not a wizard stage they run (fewest-user-steps A3):
 * it names its `slice`, or QA wrote it. A wizard stage carries neither, and rightly keeps its commands.
 */
export function isReviewWalkthrough({ kind, slice, author }) {
  return kind === KIND_WALKTHROUGH && ((typeof slice === 'string' && slice.trim() !== '') || authorKind(author) === 'qa');
}

export const MAX_WALKTHROUGH_BODY_LINES = 10; // non-blank lines

const DEFAULT_PORTS = { 'http:': '80', 'https:': '443' };

/** An http(s) url's `host:port` (the port only when not the default) and its default port, or null for any other or unparsable url. */
function addressOf(url) {
  if (typeof url !== 'string' || !URL.canParse(url)) return null;
  const { protocol, host, port } = new URL(url);
  return Object.hasOwn(DEFAULT_PORTS, protocol) ? { host, defaultPort: port === '' ? DEFAULT_PORTS[protocol] : null } : null;
}

/**
 * The address gap (fewest-user-steps A4): the body names the url's `host:port`, as a whole word in any case,
 * so a clause can say what it is; a default port may be written or left out. The deck checks it is named,
 * not that the clause explains it.
 */
function addressGap(body, url) {
  const address = addressOf(url);
  if (address === null) return [];
  const written = address.defaultPort === null ? '' : `(?::${address.defaultPort})?`;
  const named = new RegExp(`(?<![\\w.-])${address.host.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}${written}(?![\\w-]|:\\d)`, 'i');
  return named.test(body) ? [] : [`the body names ${address.host}, saying what it is`];
}

/** The gaps in a review walkthrough, each worded as the refusal says it; [] when shaped. */
export function walkthroughShapeGaps(screens, body = '', longer = undefined, url = undefined) {
  const steps = screens.flatMap((step, index) => {
    const word = stepCommandWord(step);
    return word === null ? [] : [`step ${index + 1} has a command: \`${word}\``];
  });
  const gaps = [...steps, ...addressGap(body, url)];
  const count = body.split(/[\r\n]/).filter((line) => line.trim() !== '' && !line.trim().startsWith('Differs:')).length;
  if (longer || count <= MAX_WALKTHROUGH_BODY_LINES) return gaps;
  return [...gaps, `the body is ${count} lines, at most ${MAX_WALKTHROUGH_BODY_LINES}; the checks table goes in the PR's QA comment; or say in one line why it needs more room, as longer`];
}
