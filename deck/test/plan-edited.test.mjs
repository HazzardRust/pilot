/**
 * S3 of private-run-files (spec 4, 9; E7, E8, E18; L3, L7, A3): a plan in the run store that changes after its Sign off
 * is seen and said once on its ticket. The plan is saved by `savePlan` itself, in a store beside a clone of a local bare
 * origin that holds no plan. Nothing reaches GitHub or the user's store.
 */

import './no-open.mjs';
import { gitFixture } from '../../scripts/test/lib/git-fixture.mjs';
import { seed } from '../../scripts/test/lib/seed.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { planHome, planRef, savePlan } from '../../scripts/plan-home.mjs';
import { EVENT } from '../../hooks/lib/deck-events.js';
import { ANSWER_PARTS } from '../gate2-answer.mjs';
import { KIND_GATE1, KIND_GATE2, KIND_TICKET, SIGN_OFF } from '../items.mjs';
import { notePlanEdits } from '../plan-check.mjs';
import { fileAt, planDrift, planEdits } from '../recut.mjs';
import { DeckRefusal, addReply, listItems, postItem, registerRun, resolveItem } from '../store.mjs';
import { closeStore } from '../store-rows.mjs';
import { recutTicket } from '../store-tickets.mjs';
import { shapedTicketBody, takeLive, tempDeck } from '../testUtils.mjs';
import { plan as planText } from './lib/plan-fixture.mjs';

const { callTool } = await import('../server.mjs');

const ARTEFACT = 'plans/demo/architecture.md';
const LOCKED = '## 5. Locked decisions\n\n- **L1** One store.';
const STATUS = '## 10. Status table\n\n| S1 | planned |';
const SIGNED = planText(LOCKED, STATUS);
const slice = (owned) => `# A slice\n\n## Files owned\n\n- \`${owned}\`\n`;

/** A clone whose `feat/demo` is pilot's own tip, and the run store holding its signed plan. */
function scratch(t) {
  tempDeck(t); // puts PILOT_DECK_DIR back
  const made = gitFixture(t, 'plan-edited', (root) => {
    const { origin, sha } = seed(root, [
      { branch: 'pilot', files: { 'src/a.mjs': 'one\n', 'src/b.mjs': 'one\n' }, message: 'base' },
      { branch: 'later', from: 'pilot', files: { 'src/a.mjs': 'two\n' }, message: 'a lands' },
    ], { 'feat/demo': 'pilot' });
    const work = path.join(root, 'work');
    execFileSync('git', ['clone', '-q', '-c', 'pilot.branch=pilot', '-b', 'feat/demo', origin, work], { cwd: root, stdio: 'pipe' });
    const store = path.join(root, 'store');
    process.env.PILOT_DECK_DIR = store;
    const { dir } = planHome({ repo: work, slug: 'demo', artefact: ARTEFACT });
    fs.mkdirSync(path.join(dir, 'slices'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'architecture.md'), SIGNED);
    fs.writeFileSync(path.join(dir, 'slices', 'S1.md'), slice('src/a.mjs'));
    fs.writeFileSync(path.join(dir, 'slices', 'S3.md'), slice('src/b.mjs'));
    fs.writeFileSync(path.join(dir, 'notes.md'), 'a note\n');
    const { version } = savePlan({ repo: work, slug: 'demo', artefact: ARTEFACT });
    return { origin, work, store, dir, later: sha.later, plan: { artefact: ARTEFACT, branch: 'feat/demo', sha: sha.pilot, planVersion: version } };
  });
  process.env.PILOT_DECK_DIR = made.store;
  t.after(() => closeStore(made.store)); // Windows removes no open file, and the next test's fixture takes this folder's place
  const write = (name, text) => fs.writeFileSync(path.join(made.dir, name), text);
  const save = () => savePlan({ repo: made.work, slug: 'demo', artefact: ARTEFACT }).version;
  return { ...made, write, save };
}

const SPEC_EDITED = SIGNED.replace('1. A line.', '1. Another line.');
const changed = (...parts) => ({ state: 'changed', parts });

test('an edit after Sign off is seen', async (t) => {
  const { work, plan, dir, write, save } = scratch(t);
  assert.deepEqual(await planEdits(work, plan), { state: 'same' });

  write('architecture.md', SPEC_EDITED);
  assert.deepEqual(await planEdits(work, plan), changed('§2'));
  assert.notEqual(save(), plan.planVersion);
  assert.deepEqual(await planEdits(work, plan), changed('§2'), 'and once it is saved');

  // Each other signed part: §5, §8, and a slice file edited, added or deleted.
  write('architecture.md', SIGNED.replace('One store.', 'Two stores.').replace('the one slice', 'the first slice'));
  write('slices/S1.md', slice('src/c.mjs'));
  write('slices/S10.md', slice('src/d.mjs'));
  fs.rmSync(path.join(dir, 'slices', 'S3.md'));
  assert.deepEqual(await planEdits(work, plan), changed('§5', '§8', 'S1', 'S3', 'S10'));
});

test('a signed section that cannot be told apart is never the same', async (t) => {
  const { work, plan, write, save } = scratch(t);
  // An open code fence hides every later heading, so §5 and §8 are in neither text's sections.
  const hidden = SIGNED.replace(LOCKED, `## 3. Findings\n\n\`\`\`\n${LOCKED}`);
  write('architecture.md', hidden);
  const fenced = { ...plan, planVersion: save() };
  assert.deepEqual(await planEdits(work, fenced), { state: 'same' });
  write('architecture.md', hidden.replace('One store.', 'Two stores.'));
  assert.deepEqual(await planEdits(work, fenced), changed('§5', '§8'));
});

test('a deleted plan is seen', async (t) => {
  const { work, plan, store, dir, write } = scratch(t);
  const gone = { state: 'unreadable', dir };
  assert.deepEqual(await planEdits(work, { ...plan, planVersion: '0'.repeat(40) }), gone, 'a missing version');
  assert.deepEqual(await planEdits(work, { ...plan, planVersion: undefined }), { state: 'unreadable', dir: 'plans/demo' }, 'no version at all');

  fs.rmSync(path.join(dir, 'architecture.md'));
  assert.deepEqual(await planEdits(work, plan), changed('§2', '§5', '§8'), 'the artefact alone');
  write('architecture.md', SIGNED);
  assert.deepEqual(await planEdits(work, plan), { state: 'same' }, 'and put back');

  fs.rmSync(dir, { recursive: true, force: true });
  assert.deepEqual(await planEdits(work, plan), gone, "the run's folder");
  fs.mkdirSync(dir);
  write('run.json', '{}\n');
  assert.deepEqual(await planEdits(work, plan), gone, 'and made again by a status update, with only the record in it');
  fs.rmSync(path.join(store, 'plans'), { recursive: true, force: true });
  assert.deepEqual(await planEdits(work, plan), gone, 'the whole run store');
});

test('the signed text still reads', async (t) => {
  const { work, plan, write, save } = scratch(t);
  const { dir, sha, artefact } = planRef({ repo: work, plan });
  write('architecture.md', SPEC_EDITED);
  assert.equal(await fileAt(dir, sha, artefact), SIGNED);
  save();
  assert.equal(await fileAt(dir, sha, artefact), SIGNED);
});

test('a status row is not a change', async (t) => {
  const { work, plan, write, save } = scratch(t);
  write('architecture.md', SIGNED.replace('planned', 'merged'));
  write('notes.md', 'another note\n');
  write('run.json', '{}\n');
  assert.deepEqual(await planEdits(work, plan), { state: 'same' });
  save();
  assert.deepEqual(await planEdits(work, plan), { state: 'same' });
});

test('an old-style plan is never looked for', async (t) => {
  const { work, plan } = scratch(t);
  assert.deepEqual(await planEdits(work, { artefact: 'docs/design/demo/architecture.md', sha: plan.sha }), { state: 'same' });
});

const reread = (id) => listItems().find((item) => item.id === id);
/** The lines the deck said of the plan on this ticket. */
const saidOn = (id) => reread(id).replies.filter((reply) => reply.event === EVENT.planChanged).map((reply) => reply.text);

/** Signs a gate1 on `ticket` for `plan`, as the user does. */
function signOff(repo, plan, ticket, body = 'The design.\nBase: pilot\nExpected size: 100 changed lines in 1 layer and 1 slice') {
  takeLive(ticket);
  const gate = postItem({ kind: KIND_GATE1, title: 'Gate 1', body, repo, ...plan, locked: 1, slices: '| S1 |', sliceCount: 2, surface: false, ticket });
  addReply(gate.id, SIGN_OFF);
  resolveItem(gate.id, 'Signed off.');
  return reread(ticket);
}

/** A yellow ticket of `repo`, signed on `plan`. */
function signedTicket(repo, plan) {
  return signOff(repo, plan, postItem({ kind: KIND_TICKET, title: 'demo', body: shapedTicketBody('demo'), repo }).id);
}

/** A tool call whose plan check is waited for: what the daemon starts and leaves running. */
async function called(name, args) {
  const checks = [];
  const said = await callTool(name, args, { prWrite: () => {}, planCheck: (id, deck) => checks.push(notePlanEdits(id, { deck })) });
  await Promise.all(checks);
  return { said: said.content[0].text, checks: checks.length };
}

test('the ticket says it once', async (t) => {
  const { work, plan, dir, write } = scratch(t);
  const { id } = signedTicket(work, plan);
  const run = registerRun({ repo: work, pid: process.pid }).id;
  const status = () => called('deck_status', { run, slug: 'demo', ticket: id, slices: [{ slice: 'S1', state: 'building' }] });

  await status();
  assert.deepEqual(saidOn(id), [], 'an unchanged plan says nothing');

  write('architecture.md', SPEC_EDITED);
  for (let k = 0; k < 3; k += 1) await status();
  await Promise.all([notePlanEdits(id), notePlanEdits(id)]);
  assert.deepEqual(saidOn(id), ['Plan changed since Sign off: §2']);

  write('slices/S3.md', slice('src/c.mjs'));
  await status();
  assert.deepEqual(saidOn(id).slice(1), ['Plan changed since Sign off: §2, S3']);

  fs.rmSync(dir, { recursive: true, force: true });
  await status();
  await status();
  assert.deepEqual(saidOn(id).slice(2), [`Signed plan cannot be read: ${dir}`]);
  assert.equal(reread(id).state, 'yellow', 'and the build goes on');
});

test('the grant and the gate2 look too', async (t) => {
  const { work, plan, write } = scratch(t);
  const { id } = signedTicket(work, plan);
  write('architecture.md', SPEC_EDITED);
  const first = await called('deck_ticket', { id, action: 'co-pilot' });
  assert.equal(first.checks, 1, 'the first grant');
  assert.doesNotMatch(first.said, /drift/, 'its plan read off the stored ticket');
  assert.deepEqual(saidOn(id), ['Plan changed since Sign off: §2']);
  await called('deck_ticket', { id, action: 'release' });
  write('slices/S1.md', slice('src/c.mjs'));
  assert.equal((await called('deck_ticket', { id, action: 'co-pilot' })).checks, 1, "a successor's grant");
  assert.deepEqual(saidOn(id).slice(1), ['Plan changed since Sign off: §2, S1']);

  write('slices/S3.md', slice('src/c.mjs'));
  const body = `${ANSWER_PARTS.map((part) => `${part} plain.`).join('\n')}\n\n| spec line | result | evidence |\n| --- | --- | --- |\n| 1 | pass | node --test: 4 pass |\n\nSecurity: approve`;
  await called('deck_post', { kind: KIND_GATE2, title: 'Gate 2', body, repo: work, pr: '#250', sha: plan.sha, ticket: id });
  assert.deepEqual(saidOn(id).slice(2), ['Plan changed since Sign off: §2, S1, S3']);
});

test('a plan signed again starts afresh, and one being re-cut is left alone', async (t) => {
  const { work, plan, write, save } = scratch(t);
  const { id } = signedTicket(work, plan);
  write('slices/S3.md', slice('src/c.mjs'));
  await notePlanEdits(id);
  recutTicket(id, 're-cut check due: src/b.mjs');
  write('architecture.md', SPEC_EDITED);
  await notePlanEdits(id);
  assert.deepEqual(saidOn(id), ['Plan changed since Sign off: S3'], 'the re-cut edits its plan on purpose');

  signOff(work, { ...plan, planVersion: save() }, id, `Changed since ${plan.sha.slice(0, 7)}: §2, S3.\nBase: pilot\nExpected size: 100 changed lines in 1 layer and 1 slice`);
  await notePlanEdits(id);
  assert.equal(saidOn(id).length, 1);
  write('slices/S3.md', slice('src/d.mjs'));
  await notePlanEdits(id);
  assert.deepEqual(saidOn(id), Array(2).fill('Plan changed since Sign off: S3'), 'the same part, changed since the new Sign off');
});

test('replan and drift hold for a private plan', async (t) => {
  const { origin, work, plan, later, write, save } = scratch(t);
  assert.deepEqual(await planDrift(work, plan), { state: 'ok' }, 'a branch equal to its base');
  const refs = path.join(origin, 'refs', 'heads');
  fs.mkdirSync(refs, { recursive: true });
  fs.writeFileSync(path.join(refs, 'pilot'), `${later}\n`);
  assert.deepEqual(await planDrift(work, plan), { state: 'moved', files: ['src/a.mjs'], slices: ['S1'] });
  const unread = await planDrift(work, { ...plan, planVersion: '0'.repeat(40) });
  assert.equal(unread.state, 'unchecked');
  assert.match(unread.reason, /^git ls-tree: /);

  const { id } = signedTicket(work, plan);
  const replan = (fields) => called('deck_ticket', { id, action: 'replan', ...fields });
  const refused = (...words) => (error) => error instanceof DeckRefusal && words.every((word) => error.message.includes(word));
  write('slices/S3.md', slice('src/c.mjs'));
  await notePlanEdits(id);
  const reworded = save();
  write('architecture.md', SPEC_EDITED);
  const spec = save();
  await assert.rejects(replan({ sha: later }), refused('planVersion', 'pilot plan save demo'));
  await assert.rejects(replan({ sha: later, planVersion: reworded.slice(0, 7) }), refused('planVersion', 'pilot plan save demo'));
  await assert.rejects(replan({ sha: later, planVersion: later }), refused(later.slice(0, 7), 'cannot be read'));
  await assert.rejects(replan({ sha: 'deadbeef', planVersion: reworded }), refused('deadbeef', 'cannot be read', work));
  await assert.rejects(replan({ sha: later, planVersion: spec }), refused('§2', `Changed since ${plan.sha.slice(0, 7)}:`));
  assert.deepEqual([reread(id).plan.sha, reread(id).plan.planVersion], [plan.sha, plan.planVersion], 'a refusal moves nothing');

  assert.equal((await replan({ sha: later, planVersion: reworded })).said, `Replanned ${id} at ${later.slice(0, 7)}: signed plan kept; reworded demo/slices/S3.md.`);
  assert.deepEqual([reread(id).plan.sha, reread(id).plan.planVersion], [later, reworded]);

  // S3 changed again since the replan is said again, though the same words stand above it.
  write('architecture.md', SIGNED);
  write('slices/S3.md', slice('src/d.mjs'));
  await notePlanEdits(id);
  assert.deepEqual(saidOn(id), Array(2).fill('Plan changed since Sign off: S3'));
});

test('an old-style plan is untouched', async (t) => {
  const { work, plan } = scratch(t);
  const { id } = signedTicket(work, { artefact: 'docs/design/demo/architecture.md', branch: plan.branch, sha: plan.sha });
  const before = reread(id).replies.length;
  await notePlanEdits(id);
  assert.equal(reread(id).replies.length, before, 'a check says nothing');
  await assert.rejects(called('deck_ticket', { id, action: 'replan', sha: plan.sha, planVersion: plan.planVersion }), /takes no planVersion/);
});
