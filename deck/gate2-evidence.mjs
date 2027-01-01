/**
 * A planned ticket's gate2 carries its evidence, whatever its slice count (self-right A2): one with no walkthrough
 * carries QA's checks table (walkthrough-surface spec 3, 4). Pure but for `featureChangedNames`, the one git read, injected: the ticket and the gate2's fields in, the gaps out, so `postItem` refuses before it writes.
 */

import { execFileSync } from 'node:child_process';

import { gate2AnswerGaps } from './gate2-answer.mjs';
import { KIND_WALKTHROUGH, authorKind, sameRepo } from './items.mjs';
import { isReviewWalkthrough } from './walkthrough-shape.mjs';
import { edgeCaseIds } from '../scripts/edge-cases.mjs';
import { functionRows } from '../scripts/functions.mjs';
import { gitUnder, isPilotName } from '../scripts/pilot-branch.mjs';
import { isPrivate, planRef } from '../scripts/plan-home.mjs';
import { expectedSize, partsWords } from '../scripts/plan-size.mjs';
import { NOTE_MAX_CHARS, publicNote } from '../scripts/pr-overview.mjs';
import { runRef, runRemote } from '../scripts/remotes.mjs';

/** Lines of `body` that start with `label`, leading space aside. */
const linesStarting = (body, label) => body.split('\n').filter((line) => line.trimStart().startsWith(label)).length;

const REASON = 'surface planned, no walkthrough:';

/** The cells of a markdown table line, or `null` when the line is not one. */
function cellsOf(line) {
  const text = line.trim();
  if (!text.startsWith('|')) return null;
  return text.replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());
}

/**
 * The checks table's data rows in `body` (walkthrough-surface spec 4, L11): the first head naming spec, result and
 * evidence (case-blind), its rule line, then every table line after it, and the head's width; `null` when there is no
 * such table. Rows are not padded to the width: a wide head over many short rows would cost rows × width.
 */
function checksRows(lines) {
  const at = lines.findIndex((line, i) => {
    const head = cellsOf(line)?.map((cell) => cell.toLowerCase());
    const rule = cellsOf(lines[i + 1] ?? '');
    return head && rule && ['spec', 'result', 'evidence'].every((name) => head.some((cell) => cell.includes(name)))
      && rule.every((cell) => /^:?-+:?$/.test(cell));
  });
  if (at === -1) return null;
  const width = cellsOf(lines[at]).length;
  const rows = [];
  for (const line of lines.slice(at + 2)) {
    const cells = cellsOf(line);
    if (!cells) break;
    rows.push(cells);
  }
  return rows.length > 0 ? { rows, width } : null;
}

/**
 * A gate2's checks (walkthrough-surface spec 3, 4; L11): one that names no walkthrough carries the checks table,
 * and on a plan with a surface it says why there is none. A gate2 naming its walkthrough is not read.
 */
function checksGaps(surface, body, walkthrough) {
  if (walkthrough !== undefined) return [];
  const lines = body.split('\n');
  const reasoned = lines.some((line) => line.trimStart().startsWith(REASON) && line.trimStart().slice(REASON.length).trim() !== '');
  if (surface && !reasoned) return [`a gate2 on a plan with a surface names its walkthrough or says why not: ${REASON} <reason>`];
  const table = checksRows(lines);
  if (!table) return ['a gate2 with no walkthrough carries the checks table: | spec line | result | evidence |'];
  const empty = table.rows.findIndex((cells) => cells.length < table.width || cells.includes(''));
  return empty === -1 ? [] : [`checks table row ${empty + 1} has an empty cell`];
}

/**
 * The changed paths in `names` that are agent configuration, the path half of the security trigger (cloudflare-security-audit
 * spec 12; `skills/vertical-slicing/SKILL.md`): an `agents/` or `skills/` directory, or a settings*.json, .mcp.json or
 * CLAUDE.md file (unquoted, so archive-coverage's store-name scan skips them), at any depth (a plugin's `plugins/x/agents/`), and `hooks/` only at the root or under a `.claude/`, since
 * an app's `src/hooks/` is not agent configuration.
 */
export function pathTriggerHits(names) {
  return names.filter((name) => {
    const path = String(name).replace(/\\/g, '/');
    const base = path.split('/').at(-1);
    // Case-blind: on Windows and macOS `Agents/` and `claude.md` are the same files to the tool.
    return /(?:^|\/)(?:agents|skills)\//i.test(path) || /^(?:(?:.*\/)?\.claude\/)?hooks\//i.test(path) || /^(?:settings.*\.json|\.mcp\.json|claude\.md)$/i.test(base);
  });
}

const SECURITY_GRAMMAR = "a gate2's Security: value is `approve | warn | block`, optionally `, <n> kept`, or `not triggered`";

/** `null` for a `Security:` value in the grammar `approve | warn | block, <n> kept | not triggered`, else the grammar (spec 12). */
export const securityValueGap = (value) => (/^(?:(?:approve|warn|block)(?:, \d+ kept)?|not triggered)$/i.test(String(value).trim()) ? null : SECURITY_GRAMMAR);

/**
 * The gaps in a gate2's `Security:` line (cloudflare-security-audit spec 9, 12; A8): it is there, in the grammar, and a
 * `not triggered` holds only while `changedNames()`, the feature diff's paths, hits no path trigger. A reader that
 * throws, or none, is a gap: the trigger unread is never a pass. The judgement half stays the reviewer's.
 */
function securityGaps(body, changedNames) {
  const value = body.split('\n').map((line) => /^Security:\s*(\S.*)$/.exec(line.trimStart())?.[1]).find((said) => said !== undefined);
  if (value === undefined) return ["a gate2 carries a Security: line, the feature's security verdict or `not triggered`"];
  const malformed = securityValueGap(value);
  if (malformed) return [malformed];
  if (value.trim().toLowerCase() !== 'not triggered') return []; // case-blind as the grammar, so `NOT TRIGGERED` cannot skip the read
  let hits;
  try {
    if (typeof changedNames !== 'function') throw new Error('no reader');
    hits = pathTriggerHits(changedNames());
  } catch (err) {
    return [`a gate2 says \`Security: not triggered\` and the feature diff could not be read (${err.message}): run the security review or post again`];
  }
  if (hits.length === 0) return [];
  const named = hits.slice(0, 3).map((path) => path.replace(/[\u0000-\u001f\u007f]/g, '?').slice(0, 200)).join(', ') + (hits.length > 3 ? ` and ${hits.length - 3} more` : '');
  return [`a gate2 says \`Security: not triggered\` while the feature diff changes ${named}: run the security review`];
}

/** The newest run record in `repo` that names `ticketId`, or undefined: a gate's base is that record's `base` (deck-never-blocks S16). */
export const recordNaming = (records, repo, ticketId) => (Array.isArray(records) ? records : []).findLast((entry) => sameRepo(entry?.repo, repo) && entry?.record?.ticket === ticketId)?.record;

/** The ref a run's `base` is read at: a pilot branch, the user's or the legacy one, on the run remote; any other on origin. */
export const baseRef = (run, base) => runRef(isPilotName(base) ? runRemote(run) : 'origin', base);

/** How long reading a feature's changed names may hold the deck. */
const DIFF_MS = 30_000;

/**
 * The paths `git diff --name-only <base>...<sha>` names in `repo`, `base` as its remote has it as last fetched
 * (`baseRef`), and the local branch only where there is no such copy, since a
 * stale one lists other features' files (honest-checks L3): an argument array, never a shell (as
 * `deck/landing.mjs`); throws, saying why, on a base or sha that is not a plain ref or on any git failure.
 */
export function featureChangedNames(repo, base, sha) {
  if (typeof sha !== 'string' || !/^[0-9a-f]{7,40}$/i.test(sha)) throw new Error('the gate2 names no sha');
  if (typeof base !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(base) || base.includes('..')) throw new Error('its run record names no base');
  if (typeof repo !== 'string' || repo === '') throw new Error('the gate2 names no repository');
  const git = (args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', shell: false, timeout: DIFF_MS, maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }, windowsHide: true });
  try {
    const ref = baseRef(git, base);
    const isCopied = git(['for-each-ref', '--format=%(refname)', ref]).split(/\r?\n/).includes(ref);
    const out = git(['diff', '--name-only', '--no-renames', '-z', `${isCopied ? ref : base}...${sha}`, '--']);
    return out.split('\0').filter(Boolean);
  } catch {
    throw new Error(`git diff ${base}...${sha.slice(0, 7)} failed`);
  }
}

/** The feature's changed names as read for this post (`readGate` in `gate-reads.mjs`), or `read` here when they were not. */
export function namesOf(reads, read) {
  if (reads?.namesError) throw new Error(reads.namesError);
  return reads?.names ?? read();
}

/**
 * The gaps in a gate2 on `ticket`: its plain answer first (plain-words L2), then its checks table or walkthrough, then
 * its `Security:` line, read against `changedNames`, then the note its comment opens with (`noteGaps`); `[]` for a plan signed before `surface` existed, or no plan.
 */
export function gate2EvidenceGaps(ticket, item, changedNames) {
  const { body, walkthrough } = item;
  const surface = ticket?.plan?.surface;
  if (typeof surface !== 'boolean') return [];
  return [...gate2AnswerGaps(body), ...checksGaps(surface, body, walkthrough), ...securityGaps(body, changedNames), ...noteGaps(ticket, item)];
}

/**
 * The gap in the walkthrough a gate2 names among `items` (walkthrough-surface F1): it is a walkthrough on the gate2's
 * own ticket, or a made-up id would skip the checks table. The refusal does not echo the id.
 */
export function namedWalkthroughGaps(items, { walkthrough, ticket }) {
  if (walkthrough === undefined) return [];
  const named = items.find((item) => item.id === walkthrough);
  return named?.kind === KIND_WALKTHROUGH && named.ticket === ticket ? [] : ['a gate2 names a walkthrough on its ticket, and the walkthrough it names is not one'];
}

/** A screen's name as the plan and the lines are compared by it: no emphasis, one space, any case. */
export const screenKey = (name) => name.replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

const DIFFERS = 'Differs: <screen>: <file.png>: <what still differs or is missing, or nothing>';

/** The screen and pair each whole `Differs:` line of a walkthrough's `body` names; a line that says nothing after its picture is not one. */
const pairsOf = (body) => String(body ?? '').split('\n')
  .map((line) => /^Differs:\s*([^:]*[^:\s])\s*:\s*(\S.*?\.png)\s*:\s*\S/i.exec(line.trim()))
  .flatMap((said) => (said ? [{ key: screenKey(said[1]), file: said[2] }] : []));

/**
 * The gaps in the walkthrough `item` by `author` on `ticket` (walkthrough-surface spec 5, 6; L2, L3; picture-first spec
 * 8, A9): QA's on a plan marked `surface: false` is one; a review walkthrough, whoever posts it, owes each screen its
 * plan was signed with a `Differs:` line naming an attached picture. A wizard stage, a plan with no `screens` (signed
 * before pictures were owed) or no plan, none.
 */
export function walkthroughPlanGaps(ticket, item, author) {
  const plan = ticket?.plan;
  if (plan?.surface === false && authorKind(author) === 'qa') return [`the plan ${plan.artefact} marks no surface: no walkthrough; the checks table goes in the gate2`];
  if (!Array.isArray(plan?.screens) || !isReviewWalkthrough({ kind: KIND_WALKTHROUGH, slice: item.slice, author })) return [];
  const pairs = pairsOf(item.body);
  const attached = imageNames(item.files);
  return plan.screens.flatMap((screen) => {
    const own = pairs.filter(({ key }) => key === screenKey(screen));
    if (own.length === 0) return [`the screen ${screen} has no pair: attach it and add a line \`${DIFFERS.replace('<screen>', () => screen)}\``];
    const lost = own.find(({ file }) => !attached.has(file));
    return lost ? [`the screen ${screen} has no attached picture named ${lost.file}: attach it and post again`] : [];
  });
}

/** What each look line a surface gate1 owes says after its label (ui-design-workflow spec 10, L3; picture-first spec 3, A5). */
const LOOK_LINES = { 'Fonts:': '<what>', 'Colour means:': '<what>', 'Reference:': '<screen>: <file.png>[, <what to copy>]' };
const NO_PICTURE = '`Reference: none, <why>` when there is nothing to picture';

/** The names of the pictures among `files`, a post's attached descriptors. */
const imageNames = (files = []) => new Set(files.filter(({ type }) => type.startsWith('image/')).map(({ name }) => name));

/** What each `Reference:` line in `body` says, its label off. */
const referencesIn = (body) => String(body).split('\n').map((line) => line.trim()).filter((line) => line.startsWith('Reference:')).map((line) => line.slice('Reference:'.length).trim());

/** The screen and picture one reference names, or `undefined`: a file name may hold a comma, so it ends at its `.png`. */
function pictureOf(said) {
  const [, screen, file] = /^([^:]*[^:\s])\s*:\s*(\S.*?\.png)\s*(?:,.*)?$/i.exec(said) ?? [];
  return screen === undefined ? undefined : { screen, file };
}

/** Whether one reference gives a reason there is nothing to picture: `none, <why>`, never a bare `none` (picture-first A5). */
const reasonedNone = (said) => /^none\s*,\s*\S/i.test(said);

/** Whether a gate1's `body` says why there is nothing to picture. */
export const saysNoPicture = (body) => referencesIn(body).some(reasonedNone);

/** The picture each `Reference: <screen>: <file.png>` line of a gate1's `body` names, in order, a screen named twice kept twice (picture-first spec 3, E9). */
export const picturesOf = (body) => referencesIn(body).map(pictureOf).filter((picture) => picture !== undefined);

/**
 * What a gate1 still owes when its plan has a surface (ui-design-workflow spec 10, L3, A2; picture-first spec 3, E7): a
 * body line for the fonts and for what colour means, and per changed screen a reference whose picture is among `files`,
 * the post's attached descriptors, so the user sees the look at Gate 1. None otherwise.
 */
export function surfaceGate1Gaps(surface, body, files = []) {
  if (surface !== true) return [];
  const owed = Object.entries(LOOK_LINES).filter(([label]) => linesStarting(String(body), label) === 0)
    .map(([label, says]) => `a gate1 with a surface carries a \`${label} ${says}\` line in its body${label === 'Reference:' ? `, or ${NO_PICTURE}` : ''}`);
  const worded = referencesIn(body).filter((said) => !pictureOf(said) && !reasonedNone(said))
    .map((said) => `\`Reference: ${said}\` names no picture: write \`Reference: ${LOOK_LINES['Reference:']}\`, or ${NO_PICTURE}`);
  const attached = imageNames(files);
  const missing = picturesOf(body).filter(({ file }) => !attached.has(file))
    .map(({ screen, file }) => `the screen ${screen} has no attached picture named ${file}: attach it and post again`);
  return [...owed, ...worded, ...missing];
}

/**
 * What a signed gate1's plan keeps of the signing (picture-first spec 8, 10; A9): `signed`, the plan as signed, which a
 * replan leaves alone, and `screens`, each pictured screen once, `[]` when it had nothing to picture. No `screens` on a
 * plan with no surface, nor on a gate1 posted before pictures were owed, which would read as nothing to picture.
 */
export function signingOf({ surface, body, files, sha, planVersion }) {
  const pictured = surface === true && surfaceGate1Gaps(surface, body, files).length === 0;
  return { ...(pictured && { screens: [...new Set(picturesOf(body).map(({ screen }) => screen))] }), signed: { sha, ...(planVersion && { planVersion }) } };
}

/**
 * What a gate1 owes about where its plan is read (private-run-files E6, L3): a private plan names the version it was
 * saved as, and an old-style one, read at `sha`, names none.
 */
export function planVersionGaps({ artefact, planVersion }) {
  if (isPrivate(artefact) === (planVersion !== undefined)) return [];
  return [planVersion === undefined
    ? `a gate1 on ${artefact} names its planVersion: run pilot plan save ${artefact.split(/[\\/]/)[1]} and post the version it prints`
    : `a gate1 on ${artefact} takes no planVersion: that plan is read at its sha, and pilot plan save versions a plans/ one`];
}

/**
 * What a gate1 on `ticket` still owes when the ticket carries a re-cut mark (never-stuck spec 15, L5): a body line
 * `Changed since <sha7>:` telling the user what moved since the plan they signed. An empty list for any other gate1.
 */
export function recutGate1Gaps(ticket, body) {
  if (!ticket?.recut || /^Changed since [0-9a-f]{7}:/m.test(String(body))) return [];
  const from = typeof ticket.recut.from === 'string' ? ticket.recut.from.slice(0, 7) : 'the signed plan';
  return [`a re-cut's gate1 lists what changed since ${from}: add a line \`Changed since ${from}: <what>\` to its body`];
}

/**
 * What a gate1 on `ticket` owes about its base (landed-pr-closed spec 4, A3): a body line `Base: <base>` naming the
 * base its run record holds, so the user sees at Gate 1 what the run was cut from. Any base while the record has none.
 */
export function baseGate1Gaps(records, ticket, body) {
  if (!ticket) return [];
  const base = recordNaming(records, ticket.repo, ticket.id)?.base;
  const named = /^[ \t]*Base:[ \t]*(\S+)[ \t]*$/m.exec(String(body))?.[1];
  if (named !== undefined && (typeof base !== 'string' || named === base)) return [];
  return [`a gate1 names its run's base: add \`Base: ${typeof base === 'string' ? base : '<base>'}\``];
}

/**
 * What a gate1 on `ticket` owes about its size (build-in-layers spec 10, A5; E1-E3): a readable `Expected size:` body
 * line whose layers and slices add up to its `sliceCount`.
 */
export function sizeGate1Gaps(ticket, { body, sliceCount }) {
  if (!ticket) return [];
  const size = expectedSize(body);
  if (!size) return ['a gate1 states its size, at least 1 line and 1 layer: add `Expected size: 640 changed lines in 1 layer` (or `in 2 layers and 1 slice`), with this plan\'s own numbers'];
  const parts = size.layers + size.slices;
  if (parts === sliceCount) return [];
  return [`a gate1's size adds up to its sliceCount: ${partsWords({ sliceCount: parts, layers: size.layers })} make ${parts}, and sliceCount is ${sliceCount}`];
}

/**
 * The gaps in QA's gate2 against its plan's edge cases (edge-cases-in-plans spec 5, L8; E7, E8, E10) and functions
 * (picture-first spec 11; A9): one per `E<n>` of the signed plan's §2.1 table, and per `F<n>` of its §2.2 table that a
 * slice builds, with no comment line starting `| E<n> |` or `E<n>`. Another poster's gate2, a ticket with no signed
 * plan, a plan with neither table and a plan `readPlan` cannot read (null) are not checked.
 */
export function qaRowGaps(ticket, item, readPlan) {
  const { plan: signed } = ticket ?? {};
  if (authorKind(item?.author) !== 'qa' || typeof signed?.artefact !== 'string' || typeof signed.sha !== 'string') return [];
  const plan = readPlan(ticket.repo ?? item.repo, signed);
  if (typeof plan !== 'string') return [];
  const lines = String(item.comment ?? '').split('\n').map((line) => line.trim());
  const unsaid = (id) => !lines.some((line) => new RegExp(`^(?:\\|\\s*${id}\\s*\\||${id}\\b)`).test(line));
  const built = functionRows(plan).filter(({ id, slice }) => slice && /^F\d+$/.test(id)).map(({ id }) => id);
  return [
    ...edgeCaseIds(plan).filter(unsaid).map((id) => `the comment has no line for ${id} of the plan's edge cases; run it and add its line`),
    ...built.filter(unsaid).map((id) => `the comment has no line for ${id} of the plan's functions; try it in the reference and the build and add its line`),
  ];
}

/**
 * The gap in QA's gate2 on a private plan whose comment has no note to publish (private-run-files spec 11, E17):
 * `publicNote` is all of it that other people see. An old-style run's comment is published whole, and has none.
 */
export function noteGaps(ticket, item) {
  if (authorKind(item?.author) !== 'qa' || !isPrivate(ticket?.plan?.artefact) || publicNote(item.comment) !== null) return [];
  return [`the comment opens with a plain note, the only part other people read on the pull request: above its first table, say how this was checked in 1 to ${NOTE_MAX_CHARS} characters, with no heading, ticket, slice or decision id, file path or commit`];
}

/** The text of a signed `plan` where `planRef` says it is read (`gitUnder`, so the repo's config runs no command), or null on any failure. */
export function planAt(repo, plan) {
  if (typeof repo !== 'string' || repo === '' || typeof plan?.artefact !== 'string') return null;
  try {
    const { dir, sha, artefact } = planRef({ repo, plan });
    if (!/^[0-9a-f]{7,40}$/i.test(String(sha))) return null;
    const read = gitUnder(dir, { timeout: DIFF_MS })(['cat-file', 'blob', `${sha}:${artefact.replaceAll('\\', '/')}`]);
    return read.status === 0 ? read.stdout : null;
  } catch {
    return null;
  }
}

/** A gate2 naming a branch (host none, other-host spec 3) names its ticket's own, from its run record (QA F1). */
export function ownBranchGaps(records, ticket, pr) {
  if (typeof pr !== 'string' || !pr.startsWith('feat/')) return [];
  const record = recordNaming(records, ticket.repo, ticket.id);
  const own = record?.branch ?? (typeof record?.slug === 'string' ? `feat/${record.slug}` : 'none');
  return pr === own ? [] : [`a gate2's pr is its ticket's own branch, and ${ticket.id}'s run record names ${own}, not ${pr}`];
}
