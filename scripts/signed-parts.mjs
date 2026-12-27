/**
 * What a slice was signed with and no longer carries (picture-first spec 10; L11, A9, A12). `droppedParts` compares the
 * names in its Interface block, its behaviours and its functions with the signed plan's: a missing one is built as
 * signed, unless a line of the slice file, outside any fence, says where it went:
 *
 *   Renamed: <old> -> <new>            the new name stands in the Interface block or the Behaviours, for that one alone
 *   Moved: <name or F<n>> -> S<n>      a slice of §8 whose file carries it, and is held to it from then on
 *   Cut: <name or F<n>>, itm_<id>      a question on this ticket that names the part, where the user picked "Drop it" over the recommended option
 *
 * Names are compared, not meaning (A12). `signedGaps` reads both plans and the deck for `pilot integrate`, and writes nothing.
 */
import fs from 'node:fs';
import path from 'node:path';

import { CLOSED, CLOSED_BY_USER, CLOSED_WITH, KIND_QUESTION, chosenOf, messagesOf } from '../deck/items.mjs';
import { archivedItem } from '../deck/store-archive.mjs';
import { readDeck, readOnlyStore } from '../deck/store-core.mjs';
import { planSlices, read } from './edge-cases.mjs';
import { functionIds, functionRows } from './functions.mjs';
import { firstLine } from './pilot-branch.mjs';
import { git, planRef } from './plan-home.mjs';

const SLICE_FILE = /^(S\d+\w*)\.md$/;
/** A `--flag`, a `/route`, or a word. */
const WORD = /(?<![\w$-])--[A-Za-z][\w-]*|(?<![^\s`'"(|])\/[A-Za-z][\w-]*(?:\/(?:[\w-]+|:[\w-]+|<[\w-]+>|\{[\w-]+\}))*|(?<![\w$])[A-Za-z_$][\w$]*(?:-[\w$]+)*/g;
/** What makes a word of the block a name in it: the character after it. A flag or a route is one wherever it stands. */
const NAMED = /^(?:[?:(,]|\s*\})/;
/** A language's own type or value where a type or a value goes: `detail?: object,` names `detail` alone. */
const BUILT_IN = /^(?:string|number|boolean|object|null|undefined|unknown|any|void|never|true|false|str|int|float|bool)$/;
const TYPE_PLACE = /[:|&<>=]\s*$/;
/** A file's ending in a line such as `scripts/x.mjs: run()`. */
const FILE_ENDING = /^(?:[cm]?[jt]sx?|json|md|py|rs|toml|css|html)$/;
const COMMENT = /(?<![\w*.])\/\*[\s\S]*?\*\/|(?<!:)\/\/.*|(?<!\S)(?:#|--)\s.*/g;
/** A heading that states a seam: one the signed file lacks is a seam change written beside the block, not in it. */
const SEAM_HEADING = /^#{2,6}\s+(?:seams?|interface)\b/i;
const BEHAVIOUR = /^\s*\d+[.)]\s+`([^`]+)`/;
const REASON = /^\s*(?:[-*]\s+)?(Renamed|Moved|Cut):\s*(.+?)\s*$/;
const REASON_SHAPE = { Renamed: /^(.+?)\s*(?:->|→)\s*(.+)$/, Moved: /^(.+?)\s*(?:->|→)\s*(S\d+\w*)$/, Cut: /^(.+),\s*(itm_\w+)$/ };

/** The one option of a question that allows a cut. */
export const DROP_IT = 'Drop it';

/** A name as a line or a behaviour gives it: no backticks, single spaces, no closing `?` or `()`. */
const plain = (name) => name.replaceAll('`', '').replace(/\s+/g, ' ').trim().replace(/(?:\?|\(\))$/, '');

/** The slice file's Interface block without its comments: the fenced lines, or the whole section when nothing is fenced. */
function blockOf(text) {
  const { lines, inFence, body } = read(text);
  const [from, to] = body(/^## Interface\s*$/);
  const section = lines.slice(from, to);
  const inBlock = section.filter((line, i) => inFence[from + i] && !line.startsWith('```'));
  return (inBlock.length ? inBlock : section).join('\n').replace(COMMENT, '');
}

/** Each name a slice file's Interface block gives, once: its flags, its routes and the words before `?`, `:`, `(`, `,` or `}`, comments left out. */
export function interfaceNames(text) {
  const block = blockOf(text);
  const names = [...block.matchAll(WORD)].filter(({ 0: word, index }) => /^(?:--|\/)/.test(word) || (NAMED.test(block.slice(index + word.length))
    && !(BUILT_IN.test(word) && TYPE_PLACE.test(block.slice(0, index)))
    && !(FILE_ENDING.test(word) && block[index - 1] === '.')));
  return [...new Set(names.map(([word]) => word))];
}

/** What slice `n` of `plan` carries. `words` is every word of its block, since a name kept as the last argument is still there. */
function partsOf(plan, n) {
  const text = plan.slices[n] ?? '';
  const { lines, inFence, body } = read(text);
  const [from, to] = [/^## Behaviours\s*$/, /^## Tests\s*$/].map(body).find(([, end]) => end > 0) ?? [0, 0];
  const behaviours = lines.slice(from, to).flatMap((line, i) => (inFence[from + i] ? [] : BEHAVIOUR.exec(line)?.[1] ?? [])).map(plain);
  return {
    names: interfaceNames(text),
    words: new Set(blockOf(text).match(WORD)),
    behaviours,
    listed: functionIds(text),
    given: functionRows(plan.architecture).filter(({ slice }) => slice === n).map(({ id }) => id),
    seams: lines.filter((line, i) => !inFence[i] && SEAM_HEADING.test(line)),
    reasons: lines.flatMap((line, i) => {
      const [, kind, said] = (!inFence[i] && REASON.exec(line)) || [];
      const [, part, target] = (kind && REASON_SHAPE[kind].exec(said.replaceAll('`', ''))) || [];
      return part ? [{ kind, part: plain(part), to: plain(target), line: line.trim() }] : [];
    }),
  };
}

const stands = (parts, name) => parts.words.has(name) || parts.behaviours.includes(name);
const carries = (parts, part) => stands(parts, part) || parts.listed.includes(part);

/** Why a reason line does not excuse its part, or '' when it does. */
function refusalOf({ kind, part, to }, { was, is, now, n, answered }) {
  if (kind === 'Cut') return answered(to, part) ? '' : `${to} is not a question on this ticket where the user picked "${DROP_IT}" over the recommended option, with \`${part}\` in its title or body`;
  if (kind === 'Moved') {
    if (to === n || !planSlices(read(now.architecture)).has(to)) return `${to} is not another slice in §8`;
    return carries(partsOf(now, to), part) ? '' : `${to}'s file does not carry it`;
  }
  if (/^F\d+$/.test(part)) return 'a function is moved or cut, not renamed';
  if (!stands(is, to)) return `${to} is in neither the Interface block nor the Behaviours`;
  const others = is.reasons.filter((other) => other.kind === kind && other.to === to && other.part !== part).map((other) => other.part);
  if (stands(was, to)) others.push(to);
  return others.length ? `${to} already stands for ${others.join(', ')}` : '';
}

/**
 * Each signed part slice `n` of `now` lacks with no reason that holds, as a line saying to build it as signed; [] when
 * nothing is missing. A part another slice moved here is owed too. `answered(id, part)` says whether the user agreed to it in question `id`.
 */
export function droppedParts(signed, now, n, answered) {
  if (signed.slices[n] !== undefined && now.slices[n] === undefined) return [`${n} was signed with a slice file, and it is gone: put it back`];
  const was = partsOf(signed, n);
  const is = partsOf(now, n);
  const functions = new Set(['listed', 'given'].flatMap((by) => was[by].filter((id) => !is[by].includes(id))));
  const gone = [
    ...was.names.filter((name) => !is.words.has(name)).map((part) => ({ part, what: 'the interface name' })),
    ...was.behaviours.filter((name) => !is.behaviours.includes(name)).map((part) => ({ part, what: 'the behaviour' })),
    ...[...functions].map((part) => ({ part, what: 'the function' })),
  ];
  for (const from of Object.keys(now.slices).filter((other) => other !== n)) {
    for (const { kind, part, to } of partsOf(now, from).reasons) {
      if (kind === 'Moved' && to === n && !carries(is, part)) gone.push({ part, what: `what ${from} moved here,` });
    }
  }
  const gaps = gone.flatMap(({ part, what }) => {
    const tried = is.reasons.filter((reason) => reason.part === part).map((reason) => ({ reason, why: refusalOf(reason, { was, is, now, n, answered }) }));
    if (tried.some(({ why }) => why === '')) return [];
    const failed = tried.map(({ reason, why }) => ` ("${reason.line}": ${why})`).join('');
    return [`${n} dropped ${what} \`${part}\`${failed}: build it as signed`];
  });
  const added = signed.slices[n] !== undefined && is.seams.length > was.seams.length ? is.seams.filter((heading) => !was.seams.includes(heading)) : [];
  return [...added.map((heading) => `${n} has an added section "${heading.trim()}": edit the Interface block in place`), ...gaps];
}

/**
 * Whether the user's last words on a question, a Close aside, pick its option "Drop it" over the recommended one, and
 * stand. A Reopen takes the pick back. It stores no line of its own (`reopenItem`), so it shows as a close in the thread,
 * `Closed.` or `Closed with:`, that is not the close the question has now.
 */
function agreed(item) {
  const { options, recommended, resolution } = item;
  const said = messagesOf(item);
  const at = said.findLastIndex((reply) => reply?.from === 'user' && reply.text !== CLOSED);
  const picks = (replies) => chosenOf({ options, replies }) === DROP_IT;
  if (!picks(said.slice(at, at + 1)) || !options.includes(recommended) || picks([{ from: 'user', text: recommended }])) return false;
  const closes = said.slice(at + 1).filter(({ from, text }) => (from === 'user' ? text === CLOSED : text?.startsWith(CLOSED_WITH)));
  return closes.length === (resolution === CLOSED_BY_USER ? 1 : 0);
}

/** Whether a question's title or body holds `part` as a whole name: an answer allows a cut of what the user was shown, and no more. */
function names({ title, body }, part) {
  const whole = new RegExp(`(?<![\\w$/-])${part.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')}(?![\\w$/-])`);
  return [title, body].some((text) => whole.test(plain(text ?? '')));
}

/** `body`'s answer, or its failure named as `what` that cannot be read. */
function reading(what, body) {
  try {
    return body();
  } catch (err) {
    throw new Error(`${what} cannot be read (${firstLine(err)}): repair it and run again`);
  }
}

/** The plan as signed: §2.2 and slice `n`'s file, at the version `plan.signed` names, which a replan never moves. */
function signedPlan(cwd, plan, n) {
  const { dir, sha, artefact, root } = planRef({ repo: cwd, plan: { artefact: plan.artefact, ...plan.signed } });
  const file = `${root}/slices/${n}.md`;
  const show = (name) => git(dir, ['cat-file', 'blob', `${sha}:${name.replaceAll('\\', '/')}`]);
  // Listed first: an added slice has no signed file, and any other failure is one.
  const has = git(dir, ['ls-tree', '--full-tree', '--name-only', sha, '--', file]) !== '';
  return { architecture: show(artefact), slices: has ? { [n]: show(file) } : {} };
}

/** The plan as it is now, in the run's folder. */
function planIn(dir) {
  const slices = path.join(dir, 'slices');
  const names = fs.existsSync(slices) ? fs.readdirSync(slices).filter((name) => SLICE_FILE.test(name)) : [];
  return {
    architecture: fs.readFileSync(path.join(dir, 'architecture.md'), 'utf8'),
    slices: Object.fromEntries(names.map((name) => [SLICE_FILE.exec(name)[1], fs.readFileSync(path.join(slices, name), 'utf8')])),
  };
}

/**
 * `droppedParts` for slice `n` of the run whose record `recordIn` found, its ticket and its questions read from the deck
 * without writing it, the archive too. [] for a run with no ticket and a plan signed before `plan.signed` was kept (A9).
 * Throws, naming it, on what cannot be read (E20).
 */
export function signedGaps({ cwd, found, n }) {
  const id = found?.record.ticket;
  if (!id || !n) return [];
  const itemOf = (wanted) => reading("the deck's store", () => {
    readOnlyStore();
    return readDeck().items.find((item) => item?.id === wanted) ?? archivedItem(wanted);
  });
  const ticket = itemOf(id);
  if (!ticket) throw new Error(`the ticket ${id} is not in the deck's store: repair it and run again`);
  if (!ticket.plan?.signed) return [];
  const signed = reading('the signed plan', () => signedPlan(cwd, ticket.plan, n));
  const now = reading("the run's plan", () => planIn(found.dir));
  return droppedParts(signed, now, n, (question, part) => {
    const item = itemOf(question);
    return item?.kind === KIND_QUESTION && item.ticket === id && names(item, part) && agreed(item);
  });
}
