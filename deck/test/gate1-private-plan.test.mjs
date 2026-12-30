/**
 * S2 of private-run-files (spec 3, 10; E6; L2, L3): a Gate 1 is posted and signed on a plan kept in the run store.
 * The plan is saved by `savePlan` itself, in a store beside a clone of a local bare origin that holds no plan and whose
 * design and feature branches are pilot's own tip, tested once by `pilot test`. Nothing reaches GitHub or the user's store.
 */

import './no-open.mjs';
import { GIT_SLOW_MS, gitFixture } from '../../scripts/test/lib/git-fixture.mjs';
import { seed } from '../../scripts/test/lib/seed.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { planHome, savePlan } from '../../scripts/plan-home.mjs';
import { testCli } from '../../scripts/test-cli.mjs';
import { planAt, qaRowGaps } from '../gate2-evidence.mjs';
import { KIND_GATE1, SIGN_OFF } from '../items.mjs';
import { assertVerdicts } from '../lineage.mjs';
import { closeStore } from '../store-rows.mjs';
import { DeckRefusal, addReply, listItems, postItem, recordVerdicts, resolveItem } from '../store.mjs';
import { tempDeck, withTicket } from '../testUtils.mjs';
import { plan } from './lib/plan-fixture.mjs';

const { callTool } = await import('../server.mjs');

const ARTEFACT = 'plans/demo/architecture.md';
const OLD_STYLE = 'docs/design/demo/architecture.md';
const VERDICT = 'A1 Verdict: stands';
const SLOW = { timeout: GIT_SLOW_MS };
const PACKAGE = `${JSON.stringify({ name: 'x', private: true, scripts: { test: 'node -e 0', 'pilot:test-since': 'node -e 0 --' } })}\n`;
const assumed = (verdict) => plan(`## 6. Assumed decisions\n\n- **A1 One.** x\n${verdict}`);
const SIGNED = assumed('  Verdict: stands\n');

/** A repository with no plan in it, its run store holding `open` (A1 with no verdict) then `signed`, and the file edited since. */
function scratch(t) {
  tempDeck(t); // puts PILOT_DECK_DIR back
  const made = gitFixture(t, 'gate1-private-plan', (root) => {
    const { origin, sha } = seed(root, [{ branch: 'pilot', files: { 'package.json': PACKAGE }, message: 'base' }], { 'design/demo': 'pilot', 'feat/demo': 'pilot' });
    const work = path.join(root, 'work');
    execFileSync('git', ['clone', '-q', '-b', 'design/demo', origin, work], { cwd: root, stdio: 'pipe' });
    const store = path.join(root, 'store');
    process.env.PILOT_DECK_DIR = store;
    const file = planHome({ repo: work, slug: 'demo', artefact: ARTEFACT }).file('architecture.md');
    const save = (text) => {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
      return savePlan({ repo: work, slug: 'demo', artefact: ARTEFACT }).version;
    };
    const open = save(assumed(''));
    const signed = save(SIGNED);
    fs.writeFileSync(file, 'edited since, with no edge case and no verdict\n');
    const home = path.join(root, 'home');
    const printed = [];
    assert.equal(testCli(['--since', 'origin/pilot'], { cwd: work, home, print: (line) => printed.push(line) }), 0, printed.join('\n'));
    return { work, store, home, sha: sha.pilot, open, signed };
  });
  process.env.PILOT_DECK_DIR = made.store;
  t.after(() => closeStore(made.store)); // Windows removes no open file, and the next test's fixture takes this folder's place
  return made;
}

/** A gate1's fields on a red ticket of `repo` that holds the verdict record, its merge step done. */
function gate1Of(repo, sha, fields) {
  const evidence = withTicket({ sha, locked: 1, slices: '| S1 |', branch: 'design/demo', ...fields }, repo);
  resolveItem(postItem({ kind: 'question', title: 'Merge?', body: 'None.', repo, ticket: evidence.ticket, author: 'pilot:pilot-architect' }).id, 'merged nothing', 'pilot:pilot-architect');
  recordVerdicts(evidence.ticket, VERDICT);
  return { kind: KIND_GATE1, title: 'Gate 1', body: 'Assumed: A1 stands.\nBase: pilot\nExpected size: 100 changed lines in 1 layer and 2 slices', repo, ...evidence };
}

const postGate1 = ({ work, sha, home }, fields) => callTool('deck_post', gate1Of(work, sha, fields), { lineageTimeout: GIT_SLOW_MS, ledgerHome: home });

/** Signs the one gate1 on the deck as the user does, and answers its ticket. */
function signGate1() {
  const [gate] = gate1s();
  addReply(gate.id, SIGN_OFF);
  resolveItem(gate.id, 'signed');
  return listItems().find((item) => item.id === gate.ticket);
}

const gate1s = () => listItems().filter((item) => item.kind === KIND_GATE1);
const refused = (...parts) => (error) => error instanceof DeckRefusal && parts.every((part) => error.message.includes(part)) && !error.message.includes('commit');

test('a private plan passes Gate 1', (t) => {
  const { work, sha, open, signed } = scratch(t);
  const check = (planVersion, body = 'A1 stands.') => assertVerdicts(work, { sha, planVersion, artefact: ARTEFACT, body }, { record: { A1: 'stands' }, ...SLOW });
  assert.doesNotThrow(() => check(signed));
  assert.doesNotThrow(() => check(` ${signed}\n`), 'padded, as the store trims it');
  // Each refusal a plan in the repository meets, on the version posted and not the file as it is now.
  assert.throws(() => check(open), refused('A1', 'no verdict', open, 'pilot plan save demo'));
  assert.throws(() => check(signed, 'nothing named'), refused('A1', 'body'));
});

test('a missing version is refused by name', (t) => {
  const made = scratch(t);
  const { work, sha, signed } = made;
  assert.throws(() => postGate1(made, { artefact: ARTEFACT }), refused('pilot plan save demo'));
  const unknown = '0123456789abcdef0123456789abcdef01234567';
  assert.throws(() => postGate1(made, { artefact: ARTEFACT, planVersion: unknown }), refused(unknown, 'pilot plan save demo'));
  // The code sha is a commit too, but not one of the run store's.
  assert.throws(() => postGate1(made, { artefact: ARTEFACT, planVersion: sha }), refused(sha, 'pilot plan save demo'));
  assert.throws(() => postGate1(made, { artefact: ARTEFACT, planVersion: signed.slice(0, 7) }), refused('pilot plan save'));
  // Where no git check runs, the store refuses the same two by name.
  const outside = path.join(work, '..', 'not-a-repository');
  const store = (fields) => () => postItem(gate1Of(outside, sha, fields));
  assert.throws(store({ artefact: ARTEFACT }), refused('planVersion', 'pilot plan save demo'));
  assert.throws(store({ artefact: OLD_STYLE, planVersion: signed }), refused('planVersion', OLD_STYLE, 'pilot plan save'));
  assert.equal(gate1s().length, 0, 'no gate1 stored');
});

test('the signed plan keeps both', (t) => {
  const made = scratch(t);
  postGate1(made, { artefact: ARTEFACT, planVersion: made.signed });
  const { plan: kept } = signGate1();
  assert.equal(kept.sha, made.sha);
  assert.equal(kept.planVersion, made.signed);
  assert.equal(kept.slug, 'demo');
});

test("QA's gate2 is held to the private plan's edge cases", (t) => {
  const { work, store, sha, signed } = scratch(t);
  const kept = { artefact: ARTEFACT, sha, planVersion: signed };
  assert.equal(planAt(work, kept), SIGNED);
  const gaps = (comment) => qaRowGaps({ id: 'itm_1', repo: work, plan: kept }, { author: 'qa', comment }, planAt);
  assert.deepEqual(gaps('ran it'), ["the comment has no line for E1 of the plan's edge cases; run it and add its line"]);
  assert.deepEqual(gaps('| E1 | ran | ok |'), []);
  assert.equal(planAt(work, { artefact: ARTEFACT, sha }), null, 'no version is never the working file');
  fs.rmSync(path.join(store, 'plans'), { recursive: true, force: true });
  assert.equal(planAt(work, kept), null, 'nor is a run store that is gone');
});

test('a branch equal to its base is signed', (t) => {
  const made = scratch(t);
  const fields = { artefact: ARTEFACT, planVersion: made.signed, branch: 'origin/feat/demo' };
  assert.throws(() => postGate1({ ...made, home: path.join(made.store, 'no-ledger') }, fields), /no green test run/);
  assert.match(postGate1(made, fields).content[0].text, /^Posted itm_/);
  assert.equal(signGate1().state, 'yellow');
});
