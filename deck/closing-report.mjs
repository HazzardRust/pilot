/**
 * The closing report on landed (gate2-frees-lane spec 4; lander S15, spec 8b, L12). Once a landing is
 * `landed`, the deck resolves the gate2 if it is open and posts nothing: the lander posts the closing report,
 * and there is no orphan fallback. The lander's report comes bodiless, and the deck fills it with the minimal
 * report built from the ticket's run record and land's line before it is stored; that report closes the
 * ticket and wakes the pilot with `REPORT_DUE`. It never chains: the press already filled the lanes (L3).
 */

import fs from 'node:fs';

import { EVENT } from '../hooks/lib/deck-events.js';
import { runWorktrees } from '../scripts/worktrees.mjs';
import { readRefusals } from './classifier-log.mjs';
import { isPilotClose, mayPilotClose } from './blocked-shape.mjs';
import { KIND_GATE2, KIND_REPORT, KIND_STEPS, KIND_TICKET, authorKind, gate2Blockers, isAnswered, isBlocking, isOpen, isRecord, ownerOf, sameRepo } from './items.mjs';
import { findCredential } from './credential.mjs';
import { MAX_HUMAN_STEPS, MAX_HUMAN_STEP_CHARS, REPORT_DUE } from './items-bounds.mjs';
import { CONFLICT_TITLE, LANDING_KINDS } from './landing-replies.mjs';
import { filesShown } from './media-store.mjs';
import { reportAskGaps } from './report-shape.mjs';
import { FINISHED_CLEAN, rankFriction, repoKey, repoOf, storedRecord } from './runs.mjs';
import { DeckRefusal, readDeck, requireText } from './store-core.mjs';
import { noteDeck, postItem, resolveItem } from './store-items.mjs';
import { postSteps } from './store-steps.mjs';
import { recordForTicket } from './store-runs.mjs';
import { deckSnapshot } from './store-snapshot.mjs';
import { partsWords } from '../scripts/plan-size.mjs';

export { REPORT_DUE };

/** A line as the report shows it: in a code span when its own words would ask, so a report never asks (ADR 0148). */
const said = (text) => {
  const line = String(text ?? '').replace(/\s+/g, ' ').trim();
  return reportAskGaps(line).length === 0 ? line : `\`${line.replace(/`/g, "'")}\``;
};

/** The pilot's closes as the gate2 and the report list them (blocking-close spec 3, L6), bounded so a thread cannot flood either. */
const [CLOSED_BY_PILOT, MAX_CLOSES, MAX_CLOSE_TEXT] = ['Closed by the pilot:', 20, 300];

/** The closed blocking questions of `ticketId` in `repo` that the pilot closed and the user never answered (the veto is in `isPilotClose`). */
export const pilotClosesOf = (items, ticketId, repo) => items.filter((item) => item.ticket === ticketId && sameRepo(item.repo, repo)
  && !isOpen(item) && !isAnswered(item) && isPilotClose(item, item.resolution, item.resolvedBy));

/** Text past `MAX_CLOSE_TEXT` characters, cut with an ellipsis. */
const clipped = (text) => (text.length > MAX_CLOSE_TEXT ? `${text.slice(0, MAX_CLOSE_TEXT - 1)}…` : text);

/** The section's lines: the heading, then each close as `- <id> <title>: <resolution>`, at most `MAX_CLOSES` and `- and N more`, or `- none`. */
export const closedByPilotLines = (closes) => [
  CLOSED_BY_PILOT,
  ...closes.slice(0, MAX_CLOSES).map((item) => `- ${item.id} ${said(clipped(`${item.title}: ${item.resolution}`))}`),
  ...(closes.length > MAX_CLOSES ? [`- and ${closes.length - MAX_CLOSES} more`] : []),
  ...(closes.length === 0 ? ['- none'] : []),
];

/** The section's lines: `Blocked steps: <n>`, then `- <agent> <reason>: <count>` by count, agent, reason; or `Blocked steps: none`. */
export function blockedStepLines(refusals) {
  if (refusals.length === 0) return ['Blocked steps: none'];
  const counts = new Map();
  for (const { agent, reason } of refusals) {
    const row = JSON.stringify([agent, reason]);
    counts.set(row, { agent, reason, count: (counts.get(row)?.count ?? 0) + 1 });
  }
  const order = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const rows = [...counts.values()].sort((a, b) => b.count - a.count || order(a.agent, b.agent) || order(a.reason, b.reason));
  return [`Blocked steps: ${refusals.length}`, ...rows.map((row) => `- ${said(row.agent)} ${said(row.reason)}: ${row.count}`)];
}

/**
 * The ticket's blocked-step lines from the classifier log, by ticket id alone: a crew session logs its own
 * worktree's spelling of the repo, never the gate's. A log that cannot be read says so and never stops the report.
 */
function blockedStepsOf(ticket) {
  try {
    return blockedStepLines(readRefusals({ ticket }));
  } catch (err) {
    return [`Blocked steps: unknown (${said(String(err?.message ?? err).split('\n')[0])})`];
  }
}

/**
 * Land's main line, in S2's `mainLine` shapes only (one-integration-line A1): `main gets pilot: #<n>`, with
 * ` (opened)` or not; `… open a PR from <x> to main by hand`; `… no open PR`; `… unknown (<why>)`. The last one land printed.
 */
const MAIN_LINE = /^main gets pilot: (?:#(\d+)(?: \(opened\))?|open a PR from (\S+) to main by hand|merge (\S+) into main by hand|no open PR|unknown \(.*\))$/gm;

/** Land's main line and the PR or by-hand branch it names: `[line, number, byHand, merged]`, the last one land printed. */
const mainLineOf = (gate) => [...String(gate?.landing?.line ?? '').matchAll(MAIN_LINE)].at(-1) ?? [];

/** Land's line for a process cap it raised (`raiseLine` in `scripts/raise-caps.mjs`). */
const CAP_RAISED = /^cap raised: (?:SPAWN|GIT)_CEILING \d+ to \d+, count \d+$/gm;

/**
 * Each cap a landing of `gate` raised, once, read from the deck's own landing lines on its thread: a raise pushed with
 * main's merge stands though that landing was then refused, and the last landing's line no longer says it (landing-fixes A8).
 */
function capLines(gate) {
  const said = (gate?.replies ?? []).filter(({ event }) => event === EVENT.landingProgress || event === EVENT.landingShort);
  return [...new Set(said.flatMap(({ text }) => String(text).match(CAP_RAISED) ?? []))];
}

/** A landing's first human step, from land's main line: the one PR the user merges for main. */
function mainStep(number, byHand, merged) {
  // No branch named: the PR's base is the host's default branch, which land does not print (QA F3).
  if (number !== undefined) return `Merge #${number} with a merge commit, when you want main to have it.`;
  // Run host `none` (other-host spec 3): no PR exists to open, so the branch itself is merged by hand.
  if (merged !== undefined) return `Merge ${said(merged)} into main by hand, with a merge commit.`;
  // A bare branch is on no remote yet (run remote `none`): it is pushed before a PR can name it. A pilot branch's
  // name holds no `/`; on a run remote it reads `<remote>/<name>`.
  if (byHand !== undefined && !byHand.includes('/')) return `Push ${said(byHand)}, then open a PR from ${said(byHand)} to main by hand, and merge it with a merge commit.`;
  if (byHand !== undefined) return `Open a PR from ${said(byHand)} to main by hand, and merge it with a merge commit.`;
  return 'land named no main PR, so check which PR brings pilot to main.';
}

/** What stands in for a step or a worktree path that looks like a credential, so the thread and report still post and store none. */
const STEP_WITHHELD = 'A step is in the run record; it named a credential-shaped value.';
const LEFT_WITHHELD = 'a worktree whose path looks like a credential (withheld)';

/** A step as the thread may store it: one line of at most `MAX_HUMAN_STEP_CHARS`, or `STEP_WITHHELD`. */
const stepText = (text) => {
  const line = text.replace(/\s+/g, ' ');
  return findCredential(line) ? STEP_WITHHELD : line.length > MAX_HUMAN_STEP_CHARS ? `${line.slice(0, MAX_HUMAN_STEP_CHARS - 1)}…` : line;
};

/**
 * A landing's human steps: the main-PR step land's `main gets pilot:` line names, then the record's recorded
 * steps. A worktree left is the report's to name, never a step. Past 20 the recorded steps' overflow folds into
 * a pointer to the record. Each one line of at most 300 characters; one naming a credential-shaped value is a
 * neutral pointer, since `postSteps` would refuse the thread. A struck step is the report's (`struckLines`), never the
 * thread's, so the overflow counts unstruck steps only (fewest-user-steps L3).
 */
export function stepsOf(record, gate) {
  const recorded = humanStepsOf(record).filter((step) => step?.struck === undefined).map((step) => String(step?.text ?? '').trim()).filter(Boolean);
  const room = MAX_HUMAN_STEPS - 1;
  const kept = recorded.length > room ? [...recorded.slice(0, room - 1), `${recorded.length - room + 1} more steps are in the run record's humanSteps.`] : recorded;
  const [, number, byHand, merged] = mainLineOf(gate);
  return [mainStep(number, byHand, merged), ...kept].map((text) => ({ text: stepText(text) }));
}

/** The record's human steps, struck ones too: none when it holds no list. */
const humanStepsOf = (record) => (Array.isArray(record?.humanSteps) ? record.humanSteps : []);

/**
 * The report's `Steps struck:` section (fewest-user-steps L3): each struck step as `- <text>: <why>`, each part through
 * `said()` and `stepText()` on its own, so a why is a line of text, clipped alone, and a credential-shaped one withheld; or `- none`.
 */
function struckLines(record) {
  const struck = humanStepsOf(record).filter((step) => step?.struck !== undefined);
  const lines = struck.map((step) => `- ${said(stepText(String(step?.text ?? '')))}: ${said(stepText(String(step.struck)))}`);
  return ['Steps struck:', ...(lines.length > 0 ? lines : ['- none'])];
}

/** The `left` line of a git that could not list: the cause's first line when there is one. */
const noneRecorded = (cause) => {
  const why = String(cause?.message ?? '').split('\n')[0];
  return why ? `- none recorded: ${said(why)}` : '- none recorded';
};

/**
 * The record's test runs in one line (tested-once spec 4): `test runs: <n> local, <m> min (<where> <k>, ...)`,
 * the places most runs first, after a blank line so it never reads as a slice; none when the record holds no rows.
 */
function testRunsLine(tests) {
  if (!Array.isArray(tests) || tests.length === 0) return [];
  const counts = new Map();
  for (const where of tests.map((row) => String(row?.where ?? 'unknown'))) counts.set(where, (counts.get(where) ?? 0) + 1);
  const minutes = tests.reduce((sum, row) => sum + (Number.isFinite(row?.minutes) ? row.minutes : 0), 0);
  const places = [...counts].sort(([, a], [, b]) => b - a).map(([where, k]) => `${said(where)} ${k}`);
  return ['', `test runs: ${tests.length} local, ${Math.round(minutes * 10) / 10} min (${places.join(', ')})`];
}

/** The report's `Media:` section: each kept file as `- <name> (<url>)`; none when the gate2 showed no file. */
const mediaLines = (files) => (files.length === 0 ? [] : ['', 'Media:', ...files.map((file) => `- ${said(file.name)} (${file.url})`)]);

/**
 * The minimal closing report (spec 4): the landing SHA, land's main line, the caps its landings raised, the record's slices and
 * their PRs, the run's worktrees `left` on disk, and the record's friction ranked. Built from the record,
 * the gate2's landing and `left`; it asks nothing (report-shape, ADR 0148). `left` not a list is a git
 * that could not list (an Error says why): `none recorded`. A `plan` with layers heads its rows by what they are, the
 * rows past its layers slices, a fix added later too (build-in-layers E6); one signed before layers says `Slices:`.
 */
export function closingReportOf(record, gate, left, closes = [], blocked = blockedStepLines([]), plan = undefined) {
  const { sha } = gate?.landing ?? {};
  const name = record?.feature ?? record?.slug ?? 'the feature';
  const rows = (Array.isArray(record?.slices) ? record.slices : []).filter((row) => row?.slice !== record?.slug);
  const { agents, drains } = rankFriction(record?.friction);
  const list = (entries, none) => (entries.length > 0 ? entries.map((entry) => `- ${entry}`) : [`- ${none}`]);
  // Land's main line, whole: a record line; its step is the steps thread's (human-steps L2).
  const [landLine] = mainLineOf(gate);
  const files = filesShown(gate);
  const body = [
    `Landed ${said(gate?.pr ?? 'the feature PR')} at ${said(sha ?? 'an unknown SHA')}.`,
    landLine === undefined ? 'main gets pilot: not printed by land' : said(landLine),
    ...capLines(gate),
    '',
    Number.isInteger(plan?.layers) ? `Built in ${partsWords({ sliceCount: rows.length, layers: plan.layers })}:` : 'Slices:',
    ...list(rows.map((row) => `${said(row.slice)}${row.pr ? ` (#${row.pr})` : ''}`), 'none recorded'),
    ...testRunsLine(record?.tests),
    ...mediaLines(files),
    '',
    // What is on disk when the report posts (lander-tail spec 5, L7), never land's earlier `kept` lines.
    'Worktrees left:',
    ...(Array.isArray(left) ? list(left.map((dir) => (findCredential(dir) ? LEFT_WITHHELD : said(dir))), 'none') : [noneRecorded(left)]),
    '',
    ...closedByPilotLines(closes),
    '',
    ...struckLines(record),
    '',
    ...blocked,
    '',
    'Friction:',
    ...list([
      ...agents.map((row) => `${said(row.agent)}: ${said(row.what)} (${said(row.evidence)})`),
      ...drains.map((row) => `drain: ${said(row.what)} (${row.size})`),
    ], 'none recorded'),
  ].join('\n');
  return { title: `Closing report: ${said(name)}`, body, ...(files.length > 0 ? { files } : {}) };
}

/**
 * The pilot's `Findings:` reply on a record goes into its body (gate2-frees-lane spec 4), and an open report
 * closes in that same write, silently (reports-out-of-start spec 1, L2, L5). True when it appended. `writer`
 * is the writer's kind; `at` the reply's time. A body past what the deck accepts is refused, nothing changed.
 */
export function findingsOn(item, text, writer, at) {
  if (!isRecord(item) || writer !== 'pilot' || !String(text).startsWith('Findings:')) return false;
  const body = `${item.body}\n\n${text.trim()}`;
  requireText('report', body); // the body stays within what the deck accepts of any one field
  item.body = body;
  if (item.kind === KIND_REPORT && isOpen(item)) {
    Object.assign(item, { resolution: 'Findings recorded', resolvedAt: at, resolvedBy: 'pilot' });
    delete item.notice;
  }
  return true;
}

/** An open blocking question on `ticketId` the deck or the lander posted about the landing, and a pilot close may clear. */
const isLandingQuestion = (item, ticketId) => isBlocking(item) && item.ticket === ticketId && mayPilotClose(item)
  && (item.author === 'lander' || (item.author === undefined && String(item.title).startsWith(CONFLICT_TITLE)));

/**
 * Resolve a landed gate2 (spec 4, lander S15): the gate2 only, if it is open. It posts no report and
 * finishes no record: the lander's report post does both (`postFilled`). Null when there is nothing to resolve: no landed open gate2,
 * its ticket already closed, or a blocked item open on it. Never `chainNext` (L3). A refusal from the
 * store throws to the caller. On `unwritten`, a deck the caller writes, nothing is written here.
 */
export function closeLanded(gate2Id, unwritten) {
  const { items } = unwritten ?? deckSnapshot();
  const gate = items.find((item) => item.id === gate2Id && item.kind === KIND_GATE2);
  if (gate?.landing?.state !== 'landed' || !isOpen(gate)) return null;
  const ticket = items.find((item) => item.id === gate.ticket && item.kind === KIND_TICKET);
  if (!ticket || !isOpen(ticket)) return null;
  // The landing's own questions are moot now (never-stuck spec 5); a close the user vetoed stays, and holds the gate2.
  const sha = String(gate.landing.sha ?? '').slice(0, 7) || 'an unknown SHA';
  for (const item of items) if (isLandingQuestion(item, ticket.id)) resolveItem(item.id, `Moot: landed ${sha}`, 'pilot', unwritten);
  // A blocked item the user owes keeps the gate2 open.
  if (gate2Blockers((unwritten ?? deckSnapshot()).items, ticket.id).length > 0) return null;
  return resolveItem(gate.id, `landed at ${gate.landing.sha ?? 'an unknown SHA'}`, ownerOf(gate), unwritten);
}

/**
 * Run `slug`'s worktree paths still on disk as the report posts (lander-tail spec 5, A3): read from git
 * only, no fetch and no prune. The error when git cannot list, so the post goes on with `none recorded: <why>`.
 */
export function worktreesLeft(repo, slug) {
  try {
    return runWorktrees(repo, slug).filter((dir) => fs.existsSync(dir));
  } catch (err) {
    return err;
  }
}

/** No body: a blank one (`""`, whitespace) too, since an MCP client may send one for an optional string (lander-tail spec 1). */
const isBodiless = (body) => body === undefined || (typeof body === 'string' && body.trim() === '');

/**
 * The landed gate2 and the run record a bodiless report is filled from, or null for a post that is not one: only the
 * lander's, or the pilot's unstamped, is filled, and only from a gate2 of the caller's own repository. One before its
 * gate2 has landed, with no run record, or a second on its ticket is refused: there is nothing to fill it from. All of
 * it is off one `read` of the store, taken only for a post that is filled and handed back as `deck`.
 */
export function fillOf({ kind, body, ticket, author, repo }, read = deckSnapshot) {
  if (kind !== KIND_REPORT || !isBodiless(body) || typeof ticket !== 'string') return null;
  // Only the lander, or the pilot unstamped, closes a ticket this way; any other writer gets the empty-body refusal.
  if (!LANDING_KINDS.includes(author === undefined ? 'pilot' : authorKind(author))) return null;
  const deck = read();
  const gate = deck.items.findLast((item) => item.kind === KIND_GATE2 && item.ticket === ticket);
  if (gate && !sameRepo(repoOf(repo) ?? repo, repoOf(gate.repo) ?? gate.repo)) {
    throw new DeckRefusal(`a report without a body is filled from its own repository's gate2, and ${ticket}'s is in another repository`);
  }
  if (gate?.landing?.state !== 'landed') {
    const state = gate ? `is ${gate.landing?.state ?? 'not pressed'}` : 'is missing';
    throw new DeckRefusal(`a report without a body is filled from a landed gate2, and ${ticket}'s newest gate2 ${state}`);
  }
  const { record } = recordForTicket(gate.repo, ticket, deck);
  // A report built from no record would close the ticket on an empty one; the lander is told instead.
  if (!record) throw new DeckRefusal(`a report without a body is filled from the run record, and no run record names ${ticket}`);
  // A retried post (human-steps spec 8): the ticket's one report stands, and a lost one finds its thread posted.
  const first = deck.items.find((item) => item.kind === KIND_REPORT && item.ticket === ticket);
  if (first) throw new DeckRefusal(`${ticket} already has its closing report, ${first.id}`);
  return { deck, gate, record };
}

/**
 * Post an item as `deck_post` does, filling the lander's bodiless report first (lander S15, L12): a `report`
 * with a ticket and no body, on a ticket whose newest gate2 has landed (`fillOf`), takes its title and body from
 * `closingReportOf` over the ticket's run record, and the deck notes `REPORT_DUE` on it so the pilot's
 * `Findings:` reply follows as before (one-integration-line spec 8). A report with a body is posted as it came.
 * The fill posts the ticket's steps thread (`stepsOf`) first, unless one already names the ticket (human-steps L2,
 * spec 8). The filled report also finishes the ticket's record (`finishRecord`), the lander having no run id of its
 * own for `deck_status`. The thread, the report, its line and the finish are one read and one write (deck-never-blocks
 * S16), so a refusal stores none of them. `reads` is what git already answered for this post (`readGate`); what it lacks is read here.
 * `within` is `postItem`'s.
 */
export function postFilled(fields, reads, within) {
  const { kind, body, ticket, repo } = fields ?? {};
  // A blank gate2 body gets no section, so the empty-body refusal still fires.
  if (kind === KIND_GATE2 && typeof ticket === 'string' && typeof body === 'string' && !isBodiless(body)) {
    const closes = pilotClosesOf(deckSnapshot().items, ticket, repoOf(repo) ?? repo);
    return postItem(closes.length > 0 ? { ...fields, body: `${body}\n\n${closedByPilotLines(closes).join('\n')}` } : fields, reads, within);
  }
  const fill = fillOf(fields ?? {}, readDeck); // its own copy: the post is judged on it and written on it
  if (fill === null) return postItem(fields, reads, within);
  const { deck, gate, record } = fill;
  const left = reads?.left ?? worktreesLeft(gate.repo, record.slug);
  // The steps thread before the report (L2), so the report's post leaves the ticket green under it.
  if (!deck.items.some((item) => item.kind === KIND_STEPS && item.ticket === ticket)) {
    postSteps({ ticket, repo: gate.repo, title: `Human steps: ${said(record.feature ?? record.slug)}`, steps: stepsOf(record, gate) }, deck);
  }
  // Filed under the gate2's repository, as the deck's own report was, never the poster's worktree.
  // The gate2's `files` (deck-media S8) are the deck's own field, never a poster's, and go in the post's own write (F4).
  const filled = closingReportOf(record, gate, left, pilotClosesOf(deck.items, ticket, gate.repo), blockedStepsOf(ticket), deck.items.find((item) => item.id === ticket)?.plan);
  return postItem({ ...fields, repo: gate.repo, ...filled }, undefined, (_, report) => {
    within?.(deck, report);
    noteDeck(report.id, EVENT.reportDue, REPORT_DUE, deck);
    finishRecord(deck, gate.repo, ticket);
  }, deck);
}

/**
 * The deck's own finish on the filled report (standing-lander D3): `ticket`'s newest record in `repo` reads
 * `finished: FINISHED_CLEAN`, since the lander has no run id for `deck_status`. The user signed the gate2 and it
 * landed, so the pilot's clean-finish check is not asked again; nothing chains (L3) and nothing is pruned here. The caller writes `deck`.
 */
function finishRecord(deck, repo, ticket) {
  const entry = (Array.isArray(deck.records) ? deck.records : []).findLast((one) => one?.repo === repoKey(repo) && one?.record?.ticket === ticket);
  if (!entry) return;
  const at = new Date().toISOString();
  entry.record = storedRecord({ ...entry.record, finished: FINISHED_CLEAN, finishedAt: at, updatedAt: at });
}
