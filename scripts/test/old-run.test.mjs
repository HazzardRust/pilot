/**
 * Spec 9 of private-run-files (E18): a plan signed the old way, under `docs/design/<slug>/` and with no planVersion,
 * goes from its first grant to its landing with no refusal, and its record is committed where its plan is. One run, each
 * step from the state the last one left: a bare origin, one clone, a deck store of the test's own, and no real host.
 */

import { fakeGh, git, land, passing } from './lib/land-repos.mjs';
import { gitFixture } from './lib/git-fixture.mjs';
import { seed } from './lib/seed.mjs';

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { plan } from '../../deck/test/lib/plan-fixture.mjs';
import { shapedTicketBody, takeLive, tempDeck } from '../../deck/testUtils.mjs';

const { ANSWER_PARTS } = await import('../../deck/gate2-answer.mjs');
const { KIND_GATE1, KIND_GATE2, KIND_TICKET, SIGN_OFF } = await import('../../deck/items.mjs');
const { notePlanEdits } = await import('../../deck/plan-check.mjs');
const { callTool } = await import('../../deck/server.mjs');
const { addReply, listItems, postItem, registerRun, resolveItem } = await import('../../deck/store.mjs');
const { integrate } = await import('../integrate.mjs');

const FOLDER = 'docs/design/demo';
const EVIDENCE = ['Evidence: B1 test: red then green', 'Reviewed-by: pilot:typescript-reviewer: approve', 'Review: pilot:typescript-reviewer a1 0/0/0/0/0 0 0 0 0'];
const found = (id) => listItems().find((item) => item.id === id);

/** `feat/demo` holds the plan and `slice/demo-s1` one commit on it; the clone is on `feat/demo`. */
const repository = (t) => gitFixture(t, 'old-run', (root) => {
  const { origin, sha } = seed(root, [
    { branch: 'main', files: { 'shared.txt': 'one\n' }, message: 'base' },
    { branch: 'feat/demo', files: { [`${FOLDER}/architecture.md`]: plan(), [`${FOLDER}/slices/S1.md`]: '# S1 A thing\n\n## Behaviours\n\n1. `one` (test): `f` → 1.\n' }, message: 'docs(demo): the plan' },
    { branch: 'slice/demo-s1', files: { 's1.txt': 'x\n' }, message: 'implementer commit' },
  ], { pilot: 'main' });
  const work = path.join(root, 'work');
  git(root, 'clone', '-q', '-b', 'feat/demo', origin, work);
  return { origin, work, planned: sha['feat/demo'], slice: sha['slice/demo-s1'] };
});

/** A deck tool call as the daemon makes it, with the plan check it starts waited for. */
async function called(name, args) {
  const checks = [];
  const { content } = await callTool(name, args, { prWrite: () => {}, planCheck: (id, deck) => checks.push(notePlanEdits(id, { deck })) });
  await Promise.all(checks);
  return content[0].text;
}

test('a plan signed the old way goes from its grant to its landing with no refusal', async (t) => {
  const deck = tempDeck(t);
  const { origin, work, planned, slice } = repository(t);

  // Signed before the update: a gate1 on a committed plan, naming no planVersion.
  const { id } = postItem({ kind: KIND_TICKET, title: 'demo', body: shapedTicketBody('demo'), repo: work });
  takeLive(id);
  const gate1 = postItem({ kind: KIND_GATE1, title: 'Gate 1', body: 'The design.\nBase: pilot\nExpected size: 100 changed lines in 1 layer', repo: work, artefact: `${FOLDER}/architecture.md`, branch: 'feat/demo', sha: planned, locked: 1, slices: '| S1 |', sliceCount: 1, surface: false, ticket: id });
  addReply(gate1.id, SIGN_OFF);
  resolveItem(gate1.id, 'Signed off.');
  assert.equal(found(id).plan.planVersion, undefined);

  // The grant.
  assert.doesNotMatch(await called('deck_ticket', { id, action: 'co-pilot' }), /drift|unchecked/);
  assert.equal(found(id).state, 'yellow');

  // The build: the record goes beside the plan, and integrate reads the slice's evidence from it.
  const run = registerRun({ repo: work, pid: process.pid }).id;
  const status = (state, more) => called('deck_status', { run, slug: 'demo', ticket: id, artefact: `${FOLDER}/architecture.md`, branch: 'feat/demo', base: 'pilot', worktree: work, slices: [{ slice: 'S1 A thing', branch: 'slice/demo-s1', state }], ...more });
  await status('pushed', { trailers: { S1: { at: slice, lines: EVIDENCE } } });
  assert.equal(JSON.parse(fs.readFileSync(path.join(work, FOLDER, 'run.json'), 'utf8')).slug, 'demo');
  const built = integrate('slice/demo-s1', { cwd: work, test: 'node -e 0', host: null, holder: () => null, install: () => {} });
  assert.equal(built.ok, true, built.line);
  await status('integrated');

  // Gate 2, held to the committed plan's edge case, then signed.
  const body = `${ANSWER_PARTS.map((part) => `${part} plain.`).join('\n')}\n\n| spec line | result | evidence |\n|---|---|---|\n| 1 | pass | node --test: 1 pass |\n\nSecurity: approve`;
  const gate2 = { kind: KIND_GATE2, title: 'Gate 2', body, repo: work, pr: '#1', sha: git(work, 'rev-parse', 'HEAD'), ticket: id, author: 'pilot:pilot-qa' };
  await assert.rejects(called('deck_post', { ...gate2, comment: 'ran it' }), /no line for E1/, 'the plan is read, not skipped');
  const posted = await called('deck_post', { ...gate2, comment: '| E1 | pass | ran it |' });
  addReply(posted.match(/itm_\w+/)[0], SIGN_OFF);

  // The landing.
  const landed = land({ cwd: work, git: (args) => git(work, ...args), host: fakeGh([{ number: 1, headRefName: 'feat/demo' }]).host, test: passing });
  assert.equal(landed.sha, git(origin, 'rev-parse', 'pilot'));
  assert.equal(git(origin, 'show', 'pilot:s1.txt'), 'x');
  assert.equal(JSON.parse(git(origin, 'show', `pilot:${FOLDER}/run.json`)).slices[0].state, 'integrated', 'the record is committed beside the plan');
  assert.equal(fs.existsSync(path.join(deck, 'plans')), false, 'and no run store was made');
  assert.deepEqual(found(id).replies.filter((reply) => reply.event === 'plan-changed'), [], 'the ticket is told nothing new');
});
