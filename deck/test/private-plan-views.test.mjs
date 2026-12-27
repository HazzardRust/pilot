/**
 * private-run-files S10 (spec 3): what the deck says of a private plan. `GET /api/record` serves its folder and
 * version, the ticket row and the archive page draw the version, and a `plans/` artefact reads as an approved one.
 */

import './no-open.mjs';

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { planHome, savePlan } from '../../scripts/plan-home.mjs';
import { deckOnAPort, postStored, registered, tempDeck } from '../testUtils.mjs';

const { heldSlugs } = await import('../doctor.mjs');
const { ticketShapeGaps } = await import('../ticket-shape.mjs');
const { ticketsView } = await import('../view/tickets.mjs');
const { deckLanes, listItems, registerRun } = await import('../store.mjs');
const { renderHomePage } = await import('../ui/render.mjs');
const { archiveDetail } = await import('../archive-detail.mjs');

const MINE = 'C:/work/pilot';
const AT = '2026-12-20T10:00:00.000Z';
const VERSION = '0123456789abcdef0123456789abcdef01234567';

/** A scratch repository with a `plans/pears` run saved once in the run store of the deck now set. */
function aPrivatePlan(t) {
  const repo = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'private-views-')));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  execFileSync('git', ['init', '-q', repo]);
  const home = planHome({ repo, slug: 'pears', artefact: 'plans/pears/architecture.md' });
  fs.mkdirSync(home.dir, { recursive: true });
  fs.writeFileSync(home.file('architecture.md'), '# Pears\n');
  return { repo, dir: home.dir, version: savePlan({ repo, slug: 'pears', artefact: 'plans/pears/architecture.md', message: 'signed' }).version };
}

const aYellow = (repo, plan) => postStored({
  kind: 'ticket', title: 'Pears', body: 'x', repo, sliceCount: 2, state: 'yellow',
  plan: { branch: 'feat/pears', sha: 'abc1234', slug: 'pears', sliceCount: 2, gate1: 'itm_0000000000a1', ...plan },
});

const served = async (base, repo) => (await fetch(`${base}/api/record?repo=${encodeURIComponent(repo)}`)).json();

test('the record answer carries the folder and version of a private plan, the folder one that opens', async (t) => {
  const base = await deckOnAPort(t);
  const { repo, dir, version } = aPrivatePlan(t);
  aYellow(repo, { artefact: 'plans/pears/architecture.md', planVersion: version });

  const { plan } = (await served(base, repo)).yellow;

  assert.deepEqual(plan, { artefact: 'plans/pears/architecture.md', branch: 'feat/pears', sha: 'abc1234', planVersion: version, sliceCount: 2, dir });
  assert.equal(fs.readFileSync(path.join(plan.dir, 'architecture.md'), 'utf8'), '# Pears\n');
});

test('an old-style plan is served no folder and no version, since it is read where it is committed', async (t) => {
  const base = await deckOnAPort(t);
  const { repo } = aPrivatePlan(t);
  aYellow(repo, { artefact: 'docs/design/pears/architecture.md' });

  const { plan } = (await served(base, repo)).yellow;

  assert.equal('dir' in plan || 'planVersion' in plan, false);
});

test('a plan whose folder cannot be found is still served', async (t) => {
  const base = await deckOnAPort(t);
  const repo = path.join(os.tmpdir(), 'private-views-gone');
  aYellow(repo, { artefact: 'plans/pears/architecture.md', planVersion: VERSION });

  const { plan } = (await served(base, repo)).yellow;

  assert.equal(plan.planVersion, VERSION);
  assert.equal('dir' in plan, false);
});

const PRIVATE = { artefact: 'plans/pears/architecture.md', planVersion: VERSION, gate1: 'itm_0000000000a1', sliceCount: 1 };
const OLD = { artefact: 'docs/design/pears/architecture.md', gate1: 'itm_0000000000a1', sliceCount: 1 };

const rowArtefact = (plan) => {
  const item = { id: 'itm_0000000000r1', kind: 'ticket', title: 't', body: 'spec', repo: MINE, state: 'red', postedAt: AT, replies: [], plan };
  const reads = {
    seq: 1, items: [item], runs: [registered({ repo: MINE, startedAt: AT, pid: process.pid })], numbers: {}, agents: {}, added: [],
    lanes: { coPilots: {}, switches: {}, records: [] }, held: [], alerts: {},
  };
  return ticketsView(reads, { run: MINE }).groups.flatMap(({ rows }) => rows)[0].artefact;
};

test('the ticket row shows 7 characters of the version on a private plan, none on an old one', (t) => {
  tempDeck(t);
  assert.deepEqual(rowArtefact(PRIVATE), { name: PRIVATE.artefact, gate1: PRIVATE.gate1, version: '0123456' });
  assert.deepEqual(rowArtefact(OLD), { name: OLD.artefact, gate1: OLD.gate1 });
  const run = registerRun({ repo: MINE, pid: process.pid });
  for (const plan of [PRIVATE, OLD]) postStored({ kind: 'ticket', title: 't', body: 'spec', repo: MINE, state: 'yellow', plan });
  const page = renderHomePage(listItems(), [{ ...run, alive: true }], MINE, false, {}, {}, Date.now(), [], null, null, { weekly: true }, deckLanes());
  assert.ok(page.includes('>plans/pears/architecture.md at 0123456</a>'), 'and the page draws it');
  assert.ok(page.includes('>docs/design/pears/architecture.md</a>'));
});

test('the archive page shows the version beside the artefact, and nothing for an old plan', (t) => {
  tempDeck(t);
  const labelsOf = (plan) => {
    const ticket = postStored({ kind: 'ticket', title: 't', body: 'x', repo: MINE, resolvedAt: AT, plan });
    return archiveDetail(ticket.id).plan.map(({ label, value }) => `${label}: ${value}`);
  };
  assert.deepEqual(labelsOf(PRIVATE).slice(0, 2), [`Artefact: ${PRIVATE.artefact}`, 'Version: 0123456']);
  assert.equal(labelsOf(OLD).some((line) => line.startsWith('Version')), false);
});

test("a split run's ticket naming a private plan passes whole, and doctor holds its slug", () => {
  assert.deepEqual(ticketShapeGaps('S2-S3 of plans/pears/architecture.md'), []);
  assert.deepEqual(ticketShapeGaps('Build `plans/pears/architecture.md`.'), []);
  assert.notDeepEqual(ticketShapeGaps('see docs/plans/pears/architecture.md'), [], 'another folder called plans is no approved plan');
  const view = { records: [], open: [{ body: 'plans/pears/architecture.md and docs/design/plums/slices/S1.md' }, { body: 'plans/notes/readme.md' }] };
  assert.deepEqual(heldSlugs(view), ['pears', 'plums']);
});
