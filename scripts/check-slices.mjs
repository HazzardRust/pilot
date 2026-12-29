#!/usr/bin/env node
/**
 * A slice file's Tests are the implementer's red steps, so each must aim at a seam the
 * slice declares: `` N. `<name>`: `<Interface symbol>` → <observable result> ``, the
 * symbol present in the slice's Interface block. The file also carries one
 * `Rewrite check:` line (what stays true if the implementation behind the interface were
 * replaced) and one `Misses:` line (what the Tests cannot catch; rule `misses`), and
 * stays at or under 120 lines. ADR 0082; deep-modules L2-L4; build-in-layers A6. A `## Behaviours` section takes
 * the place of `## Tests` (spec-first L1, L5); `checkSlice` says what it checks. Each blocker in the header's
 * `after:` field names what it shares, `S<n> (<file or seam>)` (design-docs-only L8).
 * The header, above the first `## ` section, states the implementer's model and why:
 * `Model: sonnet — <reason>` or `Model: opus — <reason>` (cheaper-crew L2). The model is left
 * to the slice's precision (leaner-runs spec 7, ADR 0281); no rule reads the Reviewers line, and
 * security is reviewed once per feature (cloudflare-security-audit spec 8).
 * With a `look` behaviour it also carries the look lines (rule `look-picture`; picture-first spec 5, A5) and a
 * `Functions:` line, whose ids are the ones the plan beside its folder gives it (rule `slice-functions`; spec 5, 9).
 *
 * Usage: node scripts/check-slices.mjs <path>...
 *   A directory means its *.md files; a SKILL.md means its ````markdown worked example(s).
 *   Only the paths given are checked (L3): earlier features' slice files predate the shape.
 *   An architecture.md is checked by `checkSpec` instead: every §2 spec line carries a bar
 *   (architect-deeper spec 3, L2-L4), its §2.2 lists every function or says there is no screen (rule
 *   `function-list`; picture-first spec 9), its `## Overview` is plain (pr-overview S3), and a §8 that
 *   states its size gives each split a reason (`splitProblems`, build-in-layers spec 2-4).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { crewRoles, overviewOf, overviewProblems } from './pr-overview.mjs';
import { TEST_ITEM, cells, edgeCaseGapsAt, fenced, specLines } from './edge-cases.mjs';
import { functionGaps, functionIds, functionRows } from './functions.mjs';
import { expectedSize, partsWords } from './plan-size.mjs';

/** The plugin's own `agents/`, whose `pilot-<role>.md` names are the overview's banned role words. */
const AGENTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'agents');
const MAX_LINES = 120;
const SEAM_FIRST = /^\d+\.\s+`[^`]+`:\s+`([^`]+)`\s+→\s+\S/;
/** A blocker naming another ticket's PR, `#<digits>`. */
const PR_WAIT = /^#\d+\b/;
const AFTER_FIELD = /·\s*after:\s*(.*?)\s*(?:·|$)/;
const REASONED = /^S\d+\w*\s+\(.*\S.*\)$/;
const NONE = new Set(['', '–', '-', '—']);
const MODEL_LINE = /^Model: (?:sonnet|opus) — \S/;

/** One changed screen's picture, relative to the slice file; the screen's name may hold a colon. */
const PICTURE = /^\S.*:\s+(\.\.\/pictures\/[^/\\]+\.png)$/;
const NO_PICTURE = /^none\b/;

/** The lines of a `## <name>` section, with their 1-based line numbers; a fenced `## ` line does not end it. */
function section(lines, inFence, name) {
  const start = lines.findIndex((line, i) => !inFence[i] && line.trim() === `## ${name}`);
  if (start === -1) return null;
  const body = [];
  for (let i = start + 1; i < lines.length && (inFence[i] || !lines[i].startsWith('## ')); i++) {
    body.push({ line: i + 1, text: lines[i] });
  }
  return { line: start + 1, body };
}

/** True when `symbol` stands in `text` as a whole token, not inside a longer name. */
function names(text, symbol) {
  [text, symbol] = [text, symbol].map((s) => s.replace(/[ 	]+/g, ' '));
  for (let at = text.indexOf(symbol); at !== -1; at = text.indexOf(symbol, at + 1)) {
    const before = text[at - 1] ?? '';
    const after = text[at + symbol.length] ?? '';
    if (!/[\w-]/.test(before) && !/[\w-]/.test(after)) return true;
  }
  return false;
}

/** The `after:` field's blockers, split on the commas outside brackets. */
function blockers(field) {
  const parts = [''];
  let depth = 0;
  for (const ch of field) {
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) parts.push('');
    else parts[parts.length - 1] += ch;
  }
  return parts.map((part) => part.trim());
}

/** A `## Behaviours` line: `` <k>. `<name>` (<kind>): <evidence> `` (spec-first L1). */
const BEHAVIOUR = /^(\d+)\.\s+`([^`]+)`\s+\((test|run|look|read)\):\s+(\S.*)$/;
/** A `test` behaviour's evidence: `` `<Interface symbol>` → <observable result> ``. */
const TEST_EVIDENCE = /^`([^`]+)`\s+→\s+\S/;

/** The text's lines, its fence map and its `## Behaviours` section (null for the old `## Tests` shape). */
function parse(text) {
  const lines = text.replace(/(?:\r?\n)+$/, '').split(/\r?\n/);
  const inFence = fenced(lines);
  return { lines, inFence, behaviours: section(lines, inFence, 'Behaviours') };
}

/** One well-formed `## Behaviours` line read, or null. */
function behaviourAt({ text }) {
  const match = BEHAVIOUR.exec(text.trim());
  if (!match) return null;
  const [, n, , kind, evidence] = match;
  const symbol = kind === 'test' ? TEST_EVIDENCE.exec(evidence)?.[1] : undefined;
  return { n: Number(n), kind, symbol };
}

/** The slice's behaviours in file order; [] for an old-shape file or none. */
export function behavioursOf(text) {
  const { behaviours } = parse(text);
  return behaviours ? behaviours.body.map(behaviourAt).filter(Boolean) : [];
}

/**
 * What the header's look lines lack, for a slice with a `look` behaviour: a `Picture:` line per changed
 * screen, `Fonts:` and `Colour means:`. `Picture: none, <why>` alone owes no other line (A5). Without
 * `exists`, no picture is looked up.
 */
function lookProblems(header, exists) {
  const valued = (label) => header.filter(({ text }) => text.startsWith(`${label}:`))
    .map(({ line, text }) => ({ line, value: text.slice(label.length + 1).trim() }));
  const pictures = valued('Picture');
  const problems = pictures.flatMap(({ line, value }) => {
    const file = PICTURE.exec(value)?.[1];
    if (file) return !exists || exists(file) ? [] : [{ line, message: `there is no picture at \`${file}\`, read from the slice file's folder` }];
    if (!NO_PICTURE.test(value)) return [{ line, message: 'does not read "Picture: <screen>: ../pictures/<file>.png" or "Picture: none, <why>"' }];
    return /^none,\s*\S/.test(value) ? [] : [{ line, message: '"Picture: none" owes a reason; write "Picture: none, <why>", or name a picture' }];
  });
  const owe = (shape) => problems.push({ line: 1, message: `a slice with a \`look\` behaviour needs a "${shape}" line above the first ## section` });
  if (pictures.length === 0) owe('Picture: <screen>: ../pictures/<file>.png');
  if (pictures.length === 0 || pictures.some(({ value }) => !NO_PICTURE.test(value) || PICTURE.test(value))) {
    for (const [label, shape] of [['Fonts', 'Fonts: <what>'], ['Colour means', 'Colour means: <what>']]) {
      if (!valued(label).some(({ value }) => value)) owe(shape);
    }
  }
  return problems;
}

/** A `Functions:` line's value: ids and ranges of them, or a reasoned none. */
const FUNCTIONS = /^(?:F\d+(?:\s*[-–]\s*F\d+)?(?:\s*,\s*F\d+(?:\s*[-–]\s*F\d+)?)*|none,\s*\S.*)$/;

/**
 * What the header's `Functions:` line lacks: it is owed with a `look` behaviour, reads as ids or `none, <why>`, and
 * names the ids `given`, the ones the plan's §2.2 gives this slice, and no other. Without `given` no plan is compared.
 */
function functionProblems(header, looked, given) {
  const found = header.filter(({ text }) => text.startsWith('Functions:'));
  const line = found[0]?.line ?? 1;
  const shape = '"Functions: F1, F3-F5" or "Functions: none, <why>"';
  if (found.length > 1) return [{ line: found[1].line, message: 'a second "Functions:" line; name every function on one' }];
  if (found.length === 0 && looked) return [{ line, message: `a slice with a \`look\` behaviour needs a ${shape} line above the first ## section` }];
  if (found.length === 1 && !FUNCTIONS.test(found[0].text.slice('Functions:'.length).trim())) return [{ line, message: `does not read ${shape}` }];
  if (!given) return [];
  const listed = functionIds(found[0]?.text ?? '');
  const [missing, extra] = [given.filter((id) => !listed.includes(id)), listed.filter((id) => !given.includes(id))];
  return [
    ...(missing.length ? [{ line, message: `the plan's §2.2 gives this slice ${missing.join(', ')}, and its "Functions:" line does not list ${missing.length > 1 ? 'them' : 'it'}` }] : []),
    ...(extra.length ? [{ line, message: `its "Functions:" line lists ${extra.join(', ')}, which the plan's §2.2 does not give this slice` }] : []),
  ];
}

/**
 * Problems with one slice file's text; [] when it is seam-first. A `## Behaviours` section takes
 * the place of `## Tests` (spec-first L1): each line names a kind (rule `behaviour-kind`), a `test`
 * line names its Interface symbol (`behaviour-symbol`), and `Rewrite check:` is needed only beside a
 * `test` line. The old `## Tests` shape stays valid (L5). `exists` says whether a picture's path,
 * as the slice writes it, is there; `given` is the function ids its plan gives it.
 */
export function checkSlice(text, { exists, given } = {}) {
  const { lines, inFence, behaviours } = parse(text);
  const problems = [];
  const problem = (line, rule, message) => problems.push({ line, rule, message });

  const listed = behaviours ?? section(lines, inFence, 'Tests');
  const iface = section(lines, inFence, 'Interface');
  const interfaceText = iface ? iface.body.map(({ text: t }) => t).join('\n') : '';
  const requireInInterface = (line, symbol) => {
    if (!names(interfaceText, symbol)) problem(line, 'symbol-not-in-interface', `\`${symbol}\` is not in the Interface block`);
  };
  const items = listed ? listed.body.filter(({ text: t }) => TEST_ITEM.test(t)) : [];
  let seamTested = true;
  let looked = false;

  if (behaviours) {
    const shape = '`<name>` (test|run|look|read): <evidence>';
    if (items.length === 0) problem(behaviours.line, 'behaviour-kind', `no numbered Behaviours lines reading ${shape}`);
    const read = items.map(behaviourAt);
    seamTested = read.some((b) => b?.kind === 'test');
    looked = read.some((b) => b?.kind === 'look');
    items.forEach(({ line }, i) => {
      const behaviour = read[i];
      if (!behaviour) problem(line, 'behaviour-kind', `does not read ${shape}`);
      else if (behaviour.kind === 'test' && !behaviour.symbol) {
        problem(line, 'behaviour-symbol', 'a test behaviour reads `<Interface symbol>` → <observable result>');
      } else if (behaviour.kind === 'test') requireInInterface(line, behaviour.symbol);
    });
  } else {
    const shape = '`<name>`: `<Interface symbol>` → <observable result>';
    if (items.length === 0) problem(listed ? listed.line : 1, 'tests-shape', `no numbered Tests lines reading ${shape}`);
    for (const { line, text: item } of items) {
      const match = SEAM_FIRST.exec(item);
      if (!match) problem(line, 'tests-shape', `does not read ${shape}`);
      else requireInInterface(line, match[1]);
    }
  }

  for (const [label, rule] of [['Rewrite check', 'rewrite-check'], ['Misses', 'misses']]) {
    if (rule === 'rewrite-check' && !seamTested) continue;
    const marker = new RegExp(`^${label}:\\s*\\S`);
    const found = lines.flatMap((t, i) => (!inFence[i] && marker.test(t) ? [i + 1] : []));
    if (found.length !== 1) {
      problem(found[1] ?? (listed ? listed.line : 1), rule, `needs exactly one "${label}:" line, found ${found.length}`);
    }
  }

  const header = lines.findIndex((t, i) => !inFence[i] && AFTER_FIELD.test(t));
  if (header !== -1) {
    const field = AFTER_FIELD.exec(lines[header])[1];
    if (!NONE.has(field)) {
      for (const blocker of blockers(field).filter((b) => !REASONED.test(b))) {
        if (PR_WAIT.test(blocker)) {
          problem(header + 1, 'after-ticket', `\`${blocker}\` waits on another ticket's PR; a green ticket is on pilot already, and the order between tickets is the deck queue`);
          continue;
        }
        problem(header + 1, 'after-reason', `\`${blocker}\` in after: names no reason; write S<n> (<file or seam>)`);
      }
    }
  }

  const firstSection = lines.findIndex((t, i) => !inFence[i] && t.startsWith('## '));
  const headerLines = firstSection === -1 ? lines : lines.slice(0, firstSection);
  const model = headerLines.findIndex((t, i) => !inFence[i] && MODEL_LINE.test(t));
  if (model === -1) {
    problem(1, 'model-line', 'the header has no "Model: sonnet|opus — <reason>" line above the first ## section');
  }

  const unfenced = headerLines.map((t, i) => ({ line: i + 1, text: t })).filter((_, i) => !inFence[i]);
  if (looked) for (const { line, message } of lookProblems(unfenced, exists)) problem(line, 'look-picture', message);
  for (const { line, message } of functionProblems(unfenced, looked, given)) problem(line, 'slice-functions', message);

  if (lines.length > MAX_LINES) {
    problem(MAX_LINES + 1, 'length', `${lines.length} lines; a slice file stays at or under ${MAX_LINES}`);
  }

  return problems.sort((a, b) => a.line - b.line);
}

/** A word after which a numeral names a thing rather than bounding it (L4). */
const REFERENCE = /^(?:spec|line|adr|step|slice|item|ticket|pr)s?$/i;
const NUMERAL = /^(?!0\d)\d+(?:[.,]\d+)?(?:[–-]\d+|%|ms|s|m|h|k|x|kb|mb|gb|px|-[a-z]+)?$/i;
const NUMBER_WORD = /\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)\b/i;
const BOUND = /\b(?:at most|at least|exactly|within|under|no more than|fewer than)\b/i;
const EDGE = /^[("'*_[<>≤≥~]+|[)"'*_\],.;:!?]+$/g;

/** The body of the `## <n>` section, `## <n>` to the next `## `, with 1-based line numbers. */
function sectionLines(lines, n) {
  const inFence = fenced(lines);
  const heading = new RegExp(`^## ${n}(?:[.\\s]|$)`);
  const start = lines.findIndex((line, i) => !inFence[i] && heading.test(line));
  if (start === -1) return [];
  const body = [];
  for (let i = start + 1; i < lines.length && (inFence[i] || !lines[i].startsWith('## ')); i++) {
    body.push({ line: i + 1, text: lines[i] });
  }
  return body;
}

/** True when the text, code spans removed, holds a numeral, a number word or a bound phrase. */
function hasBar(text) {
  const prose = text.replace(/`[^`]*`/g, ' ');
  if (NUMBER_WORD.test(prose) || BOUND.test(prose)) return true;
  // A bar token is short; a long one is skipped so EDGE never backtracks over a hostile run.
  const tokens = prose.split(/\s+/).map((token) => (token.length > 64 ? '' : token.replace(EDGE, '')));
  return tokens.some((token, i) => NUMERAL.test(token) && !REFERENCE.test(tokens[i - 1] ?? ''));
}

/**
 * Problems with an architecture artefact's text: rule `spec-bar` for each §2 line with no bar,
 * `spec-practitioner` when §2 holds no `practitioner:` tag and `spec-red-team` when §6 and §8
 * hold no `red team:` line (spec 4, A1); a marker inside a code span or a fence does not count.
 * Spec lines stop at `### 2.1 Edge cases`, whose rows need no bar; rule `edge-case` names each
 * `edgeCaseGaps` sentence at its row's line (edge-cases-in-plans spec 2, 4, 13), and rule
 * `function-list` each `functionGaps` one (picture-first spec 9).
 */
export function checkSpec(markdown) {
  const lines = markdown.replace(/(?:\r?\n)+$/, '').split(/\r?\n/);
  const second = sectionLines(lines, 2);
  const inFence = fenced(lines);
  const spec = specLines(markdown);
  if (spec.length === 0) return [{ line: 1, rule: 'spec-bar', message: 'no `## 2` section with spec lines (a list or a table)' }];
  const problems = spec
    .filter(({ text }) => !hasBar(text))
    .map(({ line }) => ({
      line,
      rule: 'spec-bar',
      message: 'carries no bar: a numeral outside code and identifiers, a number word or a bound phrase such as "at most"',
    }));
  const marked = (body, marker) => body.some(({ line, text }) => !inFence[line - 1] && marker.test(text.replace(/`[^`]*`/g, ' ')));
  if (!marked(second, /\bpractitioner:/i)) {
    problems.push({ line: second[0].line - 1, rule: 'spec-practitioner', message: '§2 carries no `practitioner:` tag from the depth step' });
  }
  const sixth = sectionLines(lines, 6);
  if (!marked([...sixth, ...sectionLines(lines, 8)], /\bred team:/i)) {
    problems.push({ line: sixth.length ? sixth[0].line - 1 : 1, rule: 'spec-red-team', message: '§6 and §8 carry no `red team:` line' });
  }
  const edgeGaps = edgeCaseGapsAt(markdown).map(({ line, message }) => ({ line, rule: 'edge-case', message }));
  const functions = functionGaps(markdown).map((gap) => ({ ...gap, rule: 'function-list' }));
  const splits = splitProblems(sectionLines(lines, 8).filter(({ line }) => !inFence[line - 1]));
  return [...problems, ...edgeGaps, ...functions, ...splits, ...overviewPlain(lines, inFence)];
}

/** Why a part is separate, and whether that makes it a layer or a slice that serves layers (A9). */
const REASONS = { 'too big': 'layer', independent: 'layer', 'risky first': 'slice', 'shared part': 'slice', join: 'slice' };
const REASON = new RegExp(`^[*_\`]*(${Object.keys(REASONS).join('|')})\\b`, 'i');
const PART_ID = /^[[*_`]*(S\d+\w*)\b/;

/** A path as `split-files` compares it: forward slashes, no leading `./`, a folder without its last slash or star. */
const plainPath = (name) => path.posix.normalize(name.trim().replaceAll('\\', '/')).replace(/\/\*{0,2}$/, '');
const holds = (a, b) => a === '.' || a === b || b.startsWith(`${a}/`);

/** The parts §8's table lists under its `Slice` header, in order: id, owned paths, blockers and split reason. */
function partsOf(section) {
  const rows = section.filter(({ text }) => text.trimStart().startsWith('|')).map(({ line, text }) => ({ line, row: cells(text) }));
  const head = rows.findIndex(({ row }) => /^slice$/i.test(row[0]));
  if (head === -1) return [];
  const names = rows[head].row.map((name) => name.toLowerCase());
  return rows.slice(head + 1).flatMap(({ line, row }) => {
    const id = PART_ID.exec(row[0])?.[1];
    if (!id) return [];
    const cell = (name) => row[names.indexOf(name)] ?? '';
    return [{
      id,
      line,
      paths: [...cell('files owned').matchAll(/`([^`]+)`/g)].map(([, name]) => name),
      after: blockers(cell('after')).flatMap((blocker) => PART_ID.exec(blocker)?.[1] ?? []),
      reason: REASON.exec(cell('why separate'))?.[1].toLowerCase(),
    }];
  });
}

/**
 * The split rules (build-in-layers spec 2-4) on §8's unfenced lines; [] with no `Expected size:` line, as in every
 * plan signed before layers (spec 9). `split-reason`: of 2 or more parts, each says why it is separate. `split-shared`:
 * a shared part has a part after it. `split-join`: a join has 2 blockers. `split-files`: parts that may be built at
 * once name no file in common. `split-count`: the layers and slices are the ones the size line states.
 */
function splitProblems(section) {
  const sizeLine = section.find(({ text }) => /^\s*Expected size:/.test(text));
  if (!sizeLine) return [];
  const parts = partsOf(section);
  const problems = [];
  const problem = (line, rule, message) => problems.push({ line, rule, message });
  const byId = new Map(parts.map((part) => [part.id, part]));

  for (const { id, line, reason, after } of parts) {
    if (parts.length > 1 && !reason) {
      problem(line, 'split-reason', `${id} does not say why it is separate; open its "Why separate" cell with ${Object.keys(REASONS).join(', ')}, or join it to another part`);
    }
    if (reason === 'shared part' && !parts.some((part) => part.id !== id && part.after.includes(id))) {
      problem(line, 'split-shared', `${id} is a shared part and no part names it in After; name it as a blocker, or drop it`);
    }
    if (reason === 'join' && new Set(after.filter((blocker) => blocker !== id && byId.has(blocker))).size < 2) {
      problem(line, 'split-join', `${id} is a join and its After names fewer than 2 parts; name each part it joins`);
    }
  }

  const reached = (from) => {
    const seen = new Set();
    const next = [...from.after];
    for (let id = next.pop(); id !== undefined; id = next.pop()) {
      if (seen.has(id)) continue;
      seen.add(id);
      next.push(...(byId.get(id)?.after ?? []));
    }
    return seen;
  };
  parts.forEach((b, i) => {
    for (const a of parts.slice(0, i)) {
      if (reached(a).has(b.id) || reached(b).has(a.id)) continue;
      const shared = a.paths.flatMap((p) => b.paths.flatMap((q) => {
        const [x, y] = [p, q].map(plainPath);
        if (x === y) return [`\`${q}\``];
        return holds(x, y) || holds(y, x) ? [`\`${p}\` and \`${q}\``] : [];
      }));
      if (shared.length) problem(b.line, 'split-files', `${a.id} and ${b.id} may be built at once and both name ${shared.join(', ')}; move the file, or put one after the other`);
    }
  });

  const size = expectedSize(sizeLine.text);
  if (!size) {
    problem(sizeLine.line, 'split-count', 'the size line does not read "Expected size: <n> changed lines in <n> layer(s)", with "and <n> slice(s)" when it has any');
  } else if (parts.length < 2 || parts.every(({ reason }) => reason)) {
    const layers = parts.filter(({ reason }) => (REASONS[reason] ?? 'layer') === 'layer').length;
    if (layers !== size.layers || parts.length - layers !== size.slices) {
      const [stated, listed] = [[size.layers + size.slices, size.layers], [parts.length, layers]].map(([sliceCount, n]) => partsWords({ sliceCount, layers: n }));
      problem(sizeLine.line, 'split-count', `the size line states ${stated}; the parts listed below it make ${listed}`);
    }
  }
  return problems;
}

/**
 * Rule `overview-plain` (pr-overview S3, L6): the artefact's `## Overview` exists and meets
 * `overviewProblems` against the crew's role words; a token at its line, a bound at the heading's.
 */
function overviewPlain(lines, inFence) {
  const heading = lines.findIndex((text, at) => !inFence[at] && /^## Overview\s*$/.test(text));
  const text = overviewOf(lines.join('\n'));
  if (heading === -1 || text === null) {
    return [{ line: 1, rule: 'overview-plain', message: 'no `## Overview` section, or an empty one (skills/pr-overview)' }];
  }
  let first = heading + 1;
  while (first < lines.length - 1 && lines[first].trim() === '') first++;
  return overviewProblems(text, crewRoles(AGENTS)).map(({ line, rule, message }) => ({
    line: rule === 'overview-token' ? first + line : heading + 1,
    rule: 'overview-plain',
    message: `the overview carries ${message}`,
  }));
}

/** The function ids the plan beside a slice's folder gives it, by its file name; undefined with no such plan or no `S<n>` name. */
function givenTo(target) {
  const slice = /^S\d+/.exec(path.basename(target))?.[0];
  const plan = path.resolve(path.dirname(target), '..', 'architecture.md');
  if (!slice || !fs.existsSync(plan)) return undefined;
  return functionRows(fs.readFileSync(plan, 'utf8')).filter((row) => row.slice === slice).map(({ id }) => id);
}

/** Each slice text a path stands for, with the line its text starts after. */
function slicesAt(target) {
  if (fs.statSync(target).isDirectory()) {
    return fs
      .readdirSync(target)
      .filter((name) => name.endsWith('.md'))
      .sort()
      .flatMap((name) => slicesAt(path.join(target, name)));
  }
  const text = fs.readFileSync(target, 'utf8');
  if (path.basename(target) === 'architecture.md') return [{ file: target, offset: 0, text, check: checkSpec }];
  if (path.basename(target) !== 'SKILL.md') {
    const exists = (picture) => fs.existsSync(path.resolve(path.dirname(target), picture));
    return [{ file: target, offset: 0, text, check: checkSlice, options: { exists, given: givenTo(target) } }];
  }
  const examples = [...text.matchAll(/^````markdown\r?\n([\s\S]*?)\r?\n````/gm)].map((match) => ({
    file: target,
    offset: text.slice(0, match.index).split('\n').length,
    text: match[1],
    check: checkSlice,
  }));
  if (examples.length === 0) throw new Error(`${target} has no \`\`\`\`markdown worked example`);
  return examples;
}

function main(argv) {
  if (argv.length === 0) {
    console.error('usage: node scripts/check-slices.mjs <path>...');
    process.exit(2);
  }
  let slices;
  try {
    slices = argv.flatMap(slicesAt);
  } catch (error) {
    console.error(error.message);
    process.exit(2);
  }
  if (slices.length === 0) {
    console.error(`no slice files in ${argv.join(', ')}`);
    process.exit(2);
  }
  const failures = slices.flatMap(({ file, offset, text, check, options }) =>
    check(text, options).map(({ line, rule, message }) => `${file}:${offset + line} ${rule} ${message}`),
  );
  if (failures.length) {
    for (const failure of failures) console.log(failure);
    process.exitCode = 1;
    return;
  }
  const noun = slices.every(({ check }) => check === checkSlice) ? 'slice file(s)' : 'file(s)';
  console.log(`${slices.length} ${noun} checked`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2));
}
