/**
 * The `## Overview` of a feature's artefact, the plain summary a PR opens with (pr-overview S1; L2, L3):
 * the section read out of the markdown, the rules a person-facing text has to meet, and the built count
 * the feature PR adds under it. Reads no host or git: the caller hands in the markdown, the record and the role names.
 */

import fs from 'node:fs';

/** At most this many words in an overview. */
const MAX_WORDS = 150;
/** Sentences average at most this many words. */
const MAX_AVERAGE = 20;

/** The `## Overview` section's body, heading excluded, to the next `## ` outside a fence; null when absent or empty. */
export function overviewOf(markdown) {
  const lines = String(markdown).split(/\r?\n/);
  let fenced = false;
  let start = -1;
  let end = lines.length;
  for (let at = 0; at < lines.length; at++) {
    if (/^\s*(```|~~~)/.test(lines[at])) fenced = !fenced;
    if (fenced) continue;
    if (start === -1 && /^## Overview\s*$/.test(lines[at])) start = at + 1;
    else if (start !== -1 && lines[at].startsWith('## ')) {
      end = at;
      break;
    }
  }
  if (start === -1) return null;
  const body = lines.slice(start, end).join('\n').trim();
  return body === '' ? null : body;
}

/** The crew's role words: `agents/pilot-<role>.md` in `agentsDir`, as `<role>`. */
export function crewRoles(agentsDir) {
  return fs
    .readdirSync(agentsDir)
    .map((name) => /^pilot-(.+)\.md$/.exec(name)?.[1])
    .filter(Boolean)
    .sort();
}

const escape = (word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The text after the overview's `- **What changes**:` label; null when it has none. */
export function whatChangesOf(overviewText) {
  return /^[ \t]*-[ \t]*\*\*What changes\*\*:[ \t]*(\S.*)$/m.exec(String(overviewText))?.[1].trim() || null;
}

/** Text longer than this is one `plain-long` problem and is not scanned: the patterns run over agent-written text (plain-words L3). */
export const PLAIN_MAX_CHARS = 3000;
/** A quoted token is cut to this many chars. */
const QUOTE_MAX = 40;

/** The words in `chunk`: whitespace-split runs holding a letter or a digit. */
export const words = (chunk) => chunk.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;

/** A run of hex that is a sha: 7 to 40 long, with a digit and a letter. */
const isSha = (run) => run.length >= 7 && run.length <= 40 && /\d/.test(run) && /[a-f]/.test(run);
/** A run of path characters that is a path: a `/`, and a last part `name.ext` (`name` may hold dots), the extension opening with a letter. */
const isPath = (run) => {
  const last = run.slice(run.lastIndexOf('/') + 1);
  const dot = last.lastIndexOf('.');
  return run.includes('/') && dot > 0 && /^[\w-]/.test(last) && /^[A-Za-z]\w*$/.test(last.slice(dot + 1));
};
/** `run` without its trailing full stops, by a loop: `/\.+$/` would backtrack over a long run of dots. */
const trimDots = (run) => {
  let end = run.length;
  while (end > 0 && run[end - 1] === '.') end--;
  return run.slice(0, end);
};

/**
 * The jargon tokens, one list for every plain check (plain-words L3). Each is `[what, pattern, keep?]`:
 * every pattern holds one quantifier or a bounded one, no nested quantifier and no alternation that backtracks,
 * so a scan is linear in the line; `keep` narrows a broad run in plain code instead of in the pattern.
 */
const tokenList = (roles) => [
  ['a slice id', /(?<![\w-])S\d+(?![\w-])/g],
  ['an item id', /(?<![\w-])itm_[0-9a-f]+/g],
  ['a decision id', /(?<![\w-])[AL]\d+(?![\w-])/g],
  ['an ADR number', /(?<![\w-])ADR \d{4}(?!\d)/g],
  ['a sha', /(?<![\w-])[0-9a-f]+(?![\w/-])/g, isSha], // not a path's first part, which the path token names
  ['a path', /[\w./-]+/g, isPath],
  ['a finding id', /(?<![\w-])[A-Z]{2,8}[- ]F\d+(?![\w-])/g],
  ...(roles.length === 0 ? [] : [['a crew role name', new RegExp(`(?<![\\w-])(?:${roles.map(escape).join('|')})(?![\\w-])`, 'gi')]]),
];

/**
 * `{ line, what, token }` for each jargon token in `text`, line by line and with no length bound: every pattern is
 * linear in its line. `roles` are the crew role words; empty, role names are not tokens.
 */
export function jargonTokens(text, roles) {
  const found = [];
  const tokens = tokenList(roles);
  String(text).split(/\r?\n/).forEach((content, at) => {
    for (const [what, pattern, keep] of tokens) {
      for (const match of content.matchAll(pattern)) {
        const token = trimDots(match[0]); // a path's run takes the sentence's full stop; no other token ends in one
        if (!keep || keep(token)) found.push({ line: at + 1, what, token });
      }
    }
  });
  return found;
}

/**
 * `{ line, rule, message }` for each place `text` is not plain: a jargon token (`plain-token`, quoted with backticks
 * stripped, cut to 40 chars) or sentences averaging over 20 words (`plain-sentences`); over `PLAIN_MAX_CHARS`,
 * one `plain-long` problem and nothing else. `roles` are the crew role words; empty, role names are not checked.
 */
export function plainProblems(text, roles) {
  const body = String(text);
  if (body.length > PLAIN_MAX_CHARS) return [{ line: 1, rule: 'plain-long', message: `${body.length} chars, at most ${PLAIN_MAX_CHARS}` }];
  const problems = jargonTokens(body, roles).map(({ line, what, token }) => ({ line, rule: 'plain-token', message: `${what}: ${token.replaceAll('`', '').slice(0, QUOTE_MAX)}` }));
  const total = words(body);
  const sentences = body.split(/[.!?](?=\s|$)/).filter((chunk) => words(chunk) > 0);
  if (sentences.length > 0 && total / sentences.length > MAX_AVERAGE) {
    problems.push({ line: 1, rule: 'plain-sentences', message: `sentences average ${(total / sentences.length).toFixed(1)} words, at most ${MAX_AVERAGE}` });
  }
  return problems.sort((a, b) => a.line - b.line);
}

/**
 * `{ line, rule, message }` for each place `text` breaks a rule; `roles` are the crew role words. `plainProblems`
 * under the `overview-` names, in the order they always came: tokens, the label, the length, the sentence average.
 * Over `PLAIN_MAX_CHARS` the text is one `overview-long` (chars), never scanned and never passed.
 */
export function overviewProblems(text, roles) {
  const plain = plainProblems(text, roles).map((problem) => ({ ...problem, rule: problem.rule.replace(/^plain-/, 'overview-') }));
  if (plain.some((problem) => problem.rule === 'overview-long')) return plain;
  const problems = plain.filter((problem) => problem.rule !== 'overview-sentences');
  if (whatChangesOf(text) === null) problems.push({ line: 1, rule: 'overview-label', message: 'no `- **What changes**:` line' });
  const total = words(String(text));
  if (total > MAX_WORDS) problems.push({ line: 1, rule: 'overview-long', message: `${total} words, at most ${MAX_WORDS}` });
  problems.push(...plain.filter((problem) => problem.rule === 'overview-sentences'));
  return problems.sort((a, b) => a.line - b.line);
}

/** An @ that opens a GitHub mention: not after a word character, so an email address is left alone. */
const MENTION = /(?<!\w)@(?=[A-Za-z0-9])/g;
/** `text` with a zero-width joiner after every mention's @: it reads the same, and GitHub notifies nobody. */
export const quiet = (text) => text.replace(MENTION, `@${String.fromCharCode(0x200d)}`);

/** `Built so far: <k> of <n> parts.`, n the record's slice rows (`S<digits>`, not the feature's own row), k those whose state starts `integrated`. */
export function builtLine(record) {
  const slices = (record?.slices ?? []).filter((row) => /^S\d+/.test(String(row?.slice ?? '')));
  const built = slices.filter((row) => String(row?.state ?? '').startsWith('integrated')).length;
  return `Built so far: ${built} of ${slices.length} parts.`;
}

/** `overview` under its heading, then the built line. */
export const overviewSection = (overview, record) => `## Overview\n\n${overview}\n\n${builtLine(record)}`;

/** `## Overview`, the artefact's text, then the built line; null when the artefact has no overview. */
export function overviewBlock(markdown, record) {
  const text = overviewOf(markdown);
  return text === null ? null : overviewSection(text, record);
}

/**
 * Why `text` from a private plan is not for other people (private-run-files spec 11): an internal id, a path or a
 * sha, a text past `PLAIN_MAX_CHARS`, or a heading, which an unclosed fence leaves in when it runs an overview
 * on into the rest of the plan. Null when it may be published. Refused whole, never cut down.
 */
export function publicGap(text) {
  if (/^#{1,6} /m.test(text)) return 'a heading, or a code fence left open that runs on into the next section';
  if (text.includes('\\')) return 'a backslash, as in a Windows path';
  return plainProblems(text, []).find(({ rule }) => rule !== 'plain-sentences')?.message ?? null;
}

/** The longest note at the head of QA's comment, the part other people read. */
export const NOTE_MAX_CHARS = 600;

/**
 * What of QA's comment on a private run is published (private-run-files A1, E17): its lines above the first table,
 * a line with a `|` in it, or above an edge case row written as a line, `E<n>`. Null when there are none, when they
 * are longer than `NOTE_MAX_CHARS`, or when they hold what `publicGap` refuses.
 */
export function publicNote(comment) {
  const lines = String(comment ?? '').split(/\r?\n/);
  const end = lines.findIndex((line) => line.includes('|') || /^\s*E\d+\b/.test(line));
  const note = lines.slice(0, end === -1 ? lines.length : end).join('\n').trim();
  return note === '' || note.length > NOTE_MAX_CHARS || publicGap(note) !== null ? null : note;
}
