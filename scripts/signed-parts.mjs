/**
 * What was signed in any part of a plan and stands in no current part (picture-first spec 10; co-pilot-splits L3, A1).
 * The co-pilot may join and cut parts, so `droppedParts` compares the whole signed plan with every current part: an
 * interface name, a behaviour or a function may stand in another part than it was signed in. One that stands in none is
 * built as signed, unless a line of a current part's slice file, outside any fence, says where it went:
 *
 *   Renamed: <old> -> <new>            the new name stands in that file's Interface block or Behaviours, for that one alone
 *   Cut: <name or F<n>>, itm_<id>      a question on this ticket that names the part, where the user picked "Drop it" over the recommended option
 *
 * Names are compared, not meaning (A12). `signedGaps` reads both plans and the deck, for `pilot integrate` and for the
 * gate2, and writes nothing.
 */
import fs from 'node:fs';
import path from 'node:path';

import { CLOSED, CLOSED_BY_USER, CLOSED_WITH, DROP_IT, KIND_QUESTION, chosenOf, messagesOf } from '../deck/items.mjs';
import { archivedItem } from '../deck/store-archive.mjs';
import { isPlanned } from '../deck/startable.mjs';
import { readDeck } from '../deck/store-core.mjs';
import { planSlices, read } from './edge-cases.mjs';
import { functionIds, functionRows } from './functions.mjs';
import { firstLine } from './pilot-branch.mjs';
import { git, planRef } from './plan-home.mjs';
import { assertEvidence } from './trailers.mjs';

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
const REASON = /^\s*(?:[-*]\s+)?(Renamed|Cut):\s*(.+?)\s*$/;
const REASON_SHAPE = { Renamed: /^(.+?)\s*(?:->|→)\s*(.+)$/, Cut: /^(.+),\s*(itm_\w+)$/ };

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

/** What part `n` carries, by its slice file. `words` is every word of its block, since a name kept as the last argument is still there. */
function partOf([n, text]) {
  const { lines, inFence, body } = read(text);
  const [from, to] = [/^## Behaviours\s*$/, /^## Tests\s*$/].map(body).find(([, end]) => end > 0) ?? [0, 0];
  const behaviours = lines.slice(from, to).flatMap((line, i) => (inFence[from + i] ? [] : BEHAVIOUR.exec(line)?.[1] ?? [])).map(plain);
  return {
    n,
    names: interfaceNames(text),
    words: new Set(blockOf(text).match(WORD)),
    behaviours,
    listed: functionIds(text),
    seams: lines.filter((line, i) => !inFence[i] && SEAM_HEADING.test(line)),
    reasons: lines.flatMap((line, i) => {
      const [, kind, said] = (!inFence[i] && REASON.exec(line)) || [];
      const [, part, target] = (kind && REASON_SHAPE[kind].exec(said.replaceAll('`', ''))) || [];
      return part ? [{ kind, part: plain(part), to: plain(target), line: line.trim() }] : [];
    }),
  };
}

const stands = (part, name) => part.words.has(name) || part.behaviours.includes(name);
const named = (part, name) => part.names.includes(name) || part.behaviours.includes(name);

/** Why a reason line, in current part `holder`'s file, does not excuse its part, signed in part `n`, or '' when it does. */
function refusalOf({ kind, part, to }, holder, { n, was, is, reasons, answered }) {
  if (kind === 'Cut') return answered(to, part) ? '' : `${to} is not a question on this ticket where the user picked "${DROP_IT}" over the recommended option, with \`${part}\` in its title or body`;
  if (/^F\d+$/.test(part)) return 'a function is cut, not renamed';
  if (!stands(holder, to)) return `${to} is in neither the Interface block nor the Behaviours`;
  // Another line onto `to` counts in this file, or in any when its old name was signed beside this one: a cut gives no name twice.
  const beside = was.find((signed) => signed.n === n);
  const others = reasons.filter(({ reason, holder: by }) => reason.kind === kind && reason.to === to && reason.part !== part && (by === holder || stands(beside, reason.part))).map(({ reason }) => reason.part);
  // A signed `to` stands for itself: the holder's own, part `n`'s, or another part's that now stands nowhere but here.
  const elsewhere = is.some((other) => other !== holder && named(other, to));
  if (was.some((signed) => ([holder.n, n].includes(signed.n) ? stands(signed, to) : named(signed, to) && !elsewhere))) others.push(to);
  return others.length ? `${to} already stands for ${others.join(', ')}` : '';
}

/**
 * Each name of the `signed` plan that no part of `now` carries and no reason excuses, as a line led by the part it was
 * signed in; [] when nothing is missing. Both are `{ architecture, slices: { S1: text } }`, `now` with its current parts
 * alone. In its own part an interface name counts as any word of the block, in another only as a name, so prose does not
 * carry it. `answered(id, part)` says whether the user agreed to a cut in question `id`.
 */
export function droppedParts(signed, now, answered) {
  const [was, is] = [signed, now].map(({ slices }) => Object.entries(slices).map(partOf));
  const [givenThen, givenNow] = [signed, now].map(({ architecture }) => functionRows(architecture).filter(({ slice }) => slice));
  const kept = (n, name) => is.some((part) => part.names.includes(name) || (part.n === n && part.words.has(name)));
  const functions = new Map([
    ...givenThen.filter(({ id }) => !givenNow.some((row) => row.id === id)).map(({ id, slice }) => [id, slice]),
    ...was.flatMap(({ n, listed }) => listed.filter((id) => !is.some((part) => part.listed.includes(id))).map((id) => [id, n])),
  ]);
  const gone = [
    ...was.flatMap(({ n, names, behaviours }) => [
      ...names.filter((name) => !kept(n, name)).map((part) => ({ n, part, what: 'interface name' })),
      ...behaviours.filter((name) => !is.some((part) => part.behaviours.includes(name))).map((part) => ({ n, part, what: 'behaviour' })),
    ]),
    ...[...functions].map(([part, n]) => ({ n, part, what: 'function' })),
  ];
  const reasons = is.flatMap((holder) => holder.reasons.map((reason) => ({ reason, holder })));
  const gaps = gone.flatMap(({ n, part, what }) => {
    const tried = reasons.filter(({ reason }) => reason.part === part).map(({ reason, holder }) => ({ reason, why: refusalOf(reason, holder, { n, was, is, reasons, answered }) }));
    if (tried.some(({ why }) => why === '')) return [];
    const failed = tried.map(({ reason, why }) => ` ("${reason.line}": ${why})`).join('');
    return [`${n} dropped the ${what} \`${part}\`${failed}: build it as signed`];
  });
  const added = is.flatMap(({ n, seams }) => {
    const before = was.find((part) => part.n === n)?.seams;
    return before && seams.length > before.length ? seams.filter((heading) => !before.includes(heading)).map((heading) => ({ n, heading })) : [];
  });
  return [...added.map(({ n, heading }) => `${n} has an added section "${heading.trim()}": edit the Interface block in place`), ...gaps];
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

/** The plan as signed, at the version `plan.signed` names, which a replan never moves: its slice files less one a re-cut left behind, which its §8 does not list. */
function signedPlan(cwd, plan) {
  const { dir, sha, artefact, root } = planRef({ repo: cwd, plan: { artefact: plan.artefact, ...plan.signed } });
  const show = (name) => git(dir, ['cat-file', 'blob', `${sha}:${name.replaceAll('\\', '/')}`]);
  const files = git(dir, ['ls-tree', '--full-tree', '--name-only', '-z', sha, '--', `${root}/slices/`]).split('\0');
  const architecture = show(artefact);
  const listed = planSlices(read(architecture));
  const parts = files.flatMap((file) => SLICE_FILE.exec(path.posix.basename(file))?.[1] ?? []).filter((n) => !listed.size || listed.has(n));
  return { architecture, slices: Object.fromEntries(parts.map((n) => [n, show(`${root}/slices/${n}.md`)])) };
}

/** The plan as it is now, in the run's folder: the slice files of `parts`, or each one there with none given. */
function planIn(dir, parts) {
  const slices = path.join(dir, 'slices');
  const files = fs.existsSync(slices) ? fs.readdirSync(slices).flatMap((name) => SLICE_FILE.exec(name)?.[1] ?? []) : [];
  return {
    architecture: fs.readFileSync(path.join(dir, 'architecture.md'), 'utf8'),
    slices: Object.fromEntries(files.filter((n) => !parts || parts.includes(n)).map((n) => [n, fs.readFileSync(path.join(slices, `${n}.md`), 'utf8')])),
  };
}

/** The first behaviour of part `n` its recorded lines show no evidence for, as a line; [] when each has some. */
function unshown([n, text], trailers) {
  try {
    assertEvidence({ n, text }, trailers?.[n]?.lines ?? []);
    return [];
  } catch (err) {
    return [err.message];
  }
}

/**
 * `droppedParts` for the run whose record `recordIn` found, its ticket and its questions read from the deck without
 * writing it, the archive too. The current parts are the record's rows with their slice files, every file when it has no
 * rows. With `built` (a gate2) only a row past `planned` counts, and each one's recorded lines must show its behaviours,
 * since a behaviour written into a part already merged meets no other check. [] for a run with no ticket and a plan
 * signed before `plan.signed` was kept (A9). Throws, naming it, on what cannot be read (E20).
 *
 * The deck may run this in its own thread, so it never calls `readOnlyStore()`: a caller outside the deck does.
 */
export function signedGaps({ cwd, found, built }) {
  const id = found?.record.ticket;
  if (!id) return [];
  const itemOf = (wanted) => reading("the deck's store", () => readDeck().items.find((item) => item?.id === wanted) ?? archivedItem(wanted));
  const ticket = itemOf(id);
  if (!ticket) throw new Error(`the ticket ${id} is not in the deck's store: repair it and run again`);
  if (!ticket.plan?.signed) return [];
  const { slices: rows = [], trailers } = found.record;
  const parts = rows.filter((row) => !built || !isPlanned(row)).flatMap(({ slice }) => /^S\d+\w*/.exec(slice)?.[0] ?? []);
  const signed = reading('the signed plan', () => signedPlan(cwd, ticket.plan));
  const now = reading("the run's plan", () => planIn(found.dir, rows.length ? parts : undefined));
  const dropped = droppedParts(signed, now, (question, part) => {
    const item = itemOf(question);
    return item?.kind === KIND_QUESTION && item.ticket === id && names(item, part) && agreed(item);
  });
  return built ? [...dropped, ...Object.entries(now.slices).flatMap((part) => unshown(part, trailers))] : dropped;
}
