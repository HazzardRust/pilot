/**
 * The git a gate or a closing report waits on, and the process list a `Land again` does (deck-never-blocks L10, L11):
 * `gateAsk` takes the stored facts the reads depend on, `readGate` runs git for them, and `gateReads` runs that on a
 * worker thread, so nobody else's page waits. `callTool` takes the answer through `foundFor`, which takes the ask
 * again, refuses the post when it moved, and reads in place when it was given nothing. So no check can be skipped.
 */

import fs from 'node:fs';
import path from 'node:path';
import { isMainThread } from 'node:worker_threads';

import { firstLine, git as gitAt } from '../scripts/pilot-branch.mjs';
import { signedGaps } from '../scripts/signed-parts.mjs';
import { signedSize } from '../scripts/small-diff.mjs';
import { recordIn } from '../scripts/worktrees.mjs';
import { fillOf, worktreesLeft } from './closing-report.mjs';
import { cleanOnPilot, cleanRefusal } from './gate2-base.mjs';
import { checksRefusal } from './gate2-checks.mjs';
import { featureChangedNames, planAt, recordNaming } from './gate2-evidence.mjs';
import { KIND_GATE1, KIND_GATE2, KIND_REPORT, KIND_TICKET, authorKind, sameRepo, stateOf } from './items.mjs';
import { pidAlive } from './land-child.mjs';
import { LANDING_KINDS, LAND_AGAIN, uncheckedLanding } from './landing-replies.mjs';
import { assertOnPilotTip, assertTested, assertVerdicts } from './lineage.mjs';
import { offMain, readTable } from './off-main.mjs';
import { repoOf } from './runs.mjs';
import { DeckRefusal, readOnlyStore } from './store-core.mjs';
import { refusePoster } from './store-items.mjs';
import { recordForTicket } from './store-runs.mjs';
import { deckSnapshot } from './store-snapshot.mjs';

/**
 * What the reads of this call depend on, as plain data off the shared parse of the store, or null when it runs none.
 * `lineageTimeout` and `ledgerHome` are `callTool`'s, for the tests. Throws a bodiless report's own refusals.
 */
export function gateAsk(name, args, { lineageTimeout, ledgerHome } = {}) {
  if (name === 'deck_reply') return landAsk(args);
  if (name !== 'deck_post') return null;
  if (args?.kind === KIND_GATE1) return gate1Ask(args, { timeout: lineageTimeout, home: ledgerHome });
  if (args?.kind === KIND_GATE2) return gate2Ask(args);
  const fill = args?.kind === KIND_REPORT ? fillOf(args) : null;
  return fill && { kind: KIND_REPORT, repo: fill.gate.repo, slug: fill.record.slug };
}

function gate1Ask({ ticket: id, repo, branch, sha, planVersion, artefact, body, surface }, limits) {
  const deck = deckSnapshot();
  // The record is read off the gate's own ticket, in its own repository, whoever posts it (architect-runs-red A1).
  const ticket = deck.items.find((item) => item.id === id && item.kind === KIND_TICKET && sameRepo(item.repo, repo));
  // Its run base, when the record names one, is the ref the design branch is cut from (audit-f14 S2).
  const base = ticket ? recordForTicket(repo, ticket.id, deck).record?.base : undefined;
  return { kind: KIND_GATE1, repo, branch, sha, planVersion, artefact, body, surface, base, record: ticket?.verdicts, ...limits };
}

function gate2Ask({ ticket: given, repo, sha, checks, author }) {
  const deck = deckSnapshot();
  const id = typeof given === 'string' ? given.trim() : given; // as the store will store it
  const ticket = deck.items.find((item) => item.id === id && item.kind === KIND_TICKET);
  const record = recordNaming(deck.records, ticket?.repo ?? repo, id); // the ticket's, wherever the post came from
  const base = record?.base;
  // Only QA's gate2 is held to its plan's edge cases (`qaRowGaps`).
  const signed = authorKind(author) === 'qa' ? ticket?.plan : undefined;
  const plan = signed && { repo: ticket.repo ?? repo, sha: signed.sha, planVersion: signed.planVersion, artefact: signed.artefact };
  // Where the run's current parts are read, against the plan as signed (co-pilot-splits L3).
  const branch = record?.branch ?? `feat/${record?.slug}`;
  const split = ticket?.plan?.signed && { ticket: id, worktree: record?.worktree, branch };
  // A small job's size is measured here, from the diff the user signs (small.mjs).
  return { kind: KIND_GATE2, repo, sha, checks, base, plan, ...(split && { split }), ...(ticket && stateOf(ticket) === 'small' && { small: branch }) };
}

/** A `Land again` the store would check a living pid for; a dead one needs no list. */
function landAsk(args) {
  const mayLand = LANDING_KINDS.includes(args?.author === undefined ? 'pilot' : authorKind(args.author));
  if (!mayLand || args?.to !== undefined || typeof args?.text !== 'string' || !LAND_AGAIN.test(args.text)) return null;
  const landing = deckSnapshot().items.find((item) => item.id === args.id && item.kind === KIND_GATE2)?.landing;
  return pidAlive(landing?.pid) ? { kind: 'land', pid: landing.pid, running: landing.state === 'running' } : null;
}

/** Runs an ask's git, synchronously, on whichever thread calls it. Throws the `DeckRefusal` of a check that fails; a `land` ask runs none. */
export function readGate(ask) {
  if (ask.kind === KIND_GATE1) {
    const { repo, branch, sha, base, record, timeout, home } = ask;
    assertOnPilotTip(repo, branch, { base, timeout });
    assertVerdicts(repo, ask, { record, timeout });
    const tested = assertTested(repo, sha, { base, home, timeout });
    return tested === undefined ? {} : { tested };
  }
  if (ask.kind === KIND_GATE2) {
    const { repo, sha, checks, plan } = ask;
    assertCleanOnPilot(repo, sha);
    const unchecked = checksRefusal(repo, sha, checks);
    if (unchecked !== null) throw new DeckRefusal(unchecked);
    if (ask.split) assertAllBuilt(ask.split);
    return { ...changedNames(ask), ...(ask.small && { size: measured(ask) }), ...(plan && { plan: planAt(plan.repo, plan) }) };
  }
  if (ask.kind === KIND_REPORT) return { left: worktreesLeft(ask.repo, ask.slug) };
  return {};
}

/**
 * Refuses a gate2 while a name its plan was signed with stands in no built part, or a built part shows no evidence for a
 * behaviour (co-pilot-splits spec 4): a part dropped after the last merge meets no other check. Not checked once the
 * feature's worktree is gone, as each merge already was (A3); a folder git no longer knows is gone too. A run record
 * that is missing, names no worktree or is not `ticket`'s refuses, since nothing was checked.
 */
function assertAllBuilt({ ticket, worktree, branch }) {
  if (worktree && !fs.existsSync(path.join(worktree, '.git'))) return;
  if (!isMainThread) readOnlyStore(); // only the deck's main thread recovers a corrupt store
  let gaps;
  try {
    if (!worktree) throw new Error(`the run record of ${ticket} is missing or names no worktree`);
    const found = recordIn(worktree, branch);
    if (!found) throw new Error(`no run record for ${branch} in ${worktree}`);
    if (found.record.ticket !== ticket) throw new Error(`the run record in ${found.dir} names ${found.record.ticket ? `the ticket ${found.record.ticket}` : 'no ticket'}, not ${ticket}`);
    gaps = signedGaps({ cwd: worktree, found, built: true });
  } catch (err) {
    throw new DeckRefusal(`the signed plan was not checked: ${firstLine(err)}`);
  }
  if (gaps.length) throw new DeckRefusal(`a gate2 waits until everything signed is built: ${gaps.join('; ')}`);
}

/** A small job's size, or why it could not be measured, which refuses its gate2. */
function measured({ repo, small, sha }) {
  try {
    return signedSize((...args) => gitAt(repo, ...args), small, String(sha).trim());
  } catch (err) {
    return { error: firstLine(err) };
  }
}

/** The feature's changed names, or why they could not be read, which refuses only a gate2 that needs them. */
function changedNames({ repo, base, sha }) {
  try {
    return { names: featureChangedNames(repo, base, typeof sha === 'string' ? sha.trim() : sha) };
  } catch (err) {
    return { namesError: err.message };
  }
}

/**
 * Refuses a gate2 whose `sha` does not merge clean onto pilot (lander spec 3; L6), in the
 * item's `repo` as fetched, so the press meets no conflict; origin/<default> is not asked
 * (one-integration-line spec 1). A `repo` that is not a git checkout is not checked, as a
 * gate1's lineage is not; nor is a missing `sha`, which `postItem` refuses.
 */
function assertCleanOnPilot(repo, sha) {
  // A missing sha is the store's refusal to give, in its own words.
  if (typeof sha !== 'string' || typeof repo !== 'string' || !path.isAbsolute(repo) || repoOf(repo) === null) return;
  const clean = cleanOnPilot(repo, sha);
  if (!clean.ok) throw new DeckRefusal(cleanRefusal(sha, clean));
}

/**
 * What was found for this call, for the store write to judge by. `reads` is `gateReads`' answer for the same call:
 * left out, the reads run here (L11); null, it had none to run, so a call that needs some now has moved. Refuses a
 * call whose ask is no longer the one read for (E8), but a `Land again` on a landing already running, which the store
 * refuses in its own words whatever the list says (E12).
 */
export function foundFor(name, args, { reads, ...opts }) {
  const ask = gateAsk(name, args, opts);
  if (ask === null) return reads?.found;
  if (reads === undefined) return readGate(ask);
  if (ask.running) return { rows: reads?.found.rows ?? [] };
  if (JSON.stringify(ask) !== JSON.stringify(reads?.ask)) throw new DeckRefusal(`${args.ticket ?? args.id} changed while its post was checked; post again`);
  return reads.found;
}

/** The ask and what was found for it, read off the main thread, or null when this call runs none. A wrong poster is refused first. */
export async function gateReads(name, args, opts) {
  if (name === 'deck_post') refusePoster(args?.kind, args?.author);
  const ask = gateAsk(name, args, opts);
  if (ask === null) return null;
  if (ask.kind !== 'land') return { ask, found: await offMain('./gate-reads.mjs', 'readGate', ask) };
  const rows = await readTable().catch((err) => {
    throw uncheckedLanding(ask.pid, err);
  });
  return { ask, found: { rows } };
}
