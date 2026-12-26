/**
 * The deck refuses a gate1 whose artefact, read at the gate's `sha`, has an edge-case gap, naming the row
 * and the column; a whole plan posts; a table-less plan is refused, a re-cut's too (edge-cases-in-plans
 * spec 2, 4; E1, E4, E9; L4, L9). Real temp repositories, a clone of a local bare origin; nothing reaches GitHub.
 */

import './no-open.mjs';
import { GIT_SLOW_MS, gitFixture } from '../../scripts/test/lib/git-fixture.mjs';
import { seed } from '../../scripts/test/lib/seed.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

import { KIND_GATE1 } from '../items.mjs';
import { assertVerdicts } from '../lineage.mjs';
import { DeckRefusal, listItems } from '../store.mjs';
import { postStored, takeLive, tempDeck } from '../testUtils.mjs';
import { EDGE_ROW, SLICES, plan, specSection } from './lib/plan-fixture.mjs';

const { callTool } = await import('../server.mjs');

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const ARTEFACT = 'docs/design/x/architecture.md';

const GAP = ['# X\n', specSection([EDGE_ROW, '| E3 | 1 | empty | the deck |  | carry on | S1 | test |']), SLICES].join('\n');
const WHOLE = ['# X\n', specSection([EDGE_ROW], '2; nothing can go wrong there').replace('1. A line.', '1. A line.\n2. Another.'), SLICES].join('\n');
const TABLELESS = '# X\n\n## 2. Spec\n\n1. A line.\n\n## 8. Slices\n\n| Slice | Title |\n|---|---|\n| S1 | the one slice |\n';

/** A clone on `design/x` at pilot's tip, one artefact commit off pilot per case; one seed, one clone. */
function scratch(t) {
  return gitFixture(t, 'gate1-edge-cases:scratch', (root) => {
    const off = (branch, text) => ({ branch, from: 'pilot', files: { [ARTEFACT]: text }, message: branch });
    const { origin, sha } = seed(root, [
      { branch: 'pilot', files: { 'a.txt': 'base\n' }, message: 'a.txt' },
      off('gap', GAP),
      off('whole', WHOLE),
      off('shared', plan()),
      off('tableless', TABLELESS),
    ], { 'design/x': 'pilot' });
    const work = path.join(root, 'work');
    git(root, 'clone', '-q', '-b', 'design/x', origin, work);
    return { work, at: sha };
  });
}

const refused = (...parts) => (error) => error instanceof DeckRefusal && parts.every((part) => error.message.includes(part));
const check = (work, sha) => () => assertVerdicts(work, { sha, artefact: ARTEFACT, body: '' }, { timeout: GIT_SLOW_MS });

test('a gate1 over a gap is refused', (t) => {
  const { work, at } = scratch(t);
  assert.throws(check(work, at.gap), refused(`edge-case gaps at ${at.gap.slice(0, 7)}`, 'E3', '"What it says" is empty', 'fix them, commit, and post again'));
});

test('a whole plan passes', (t) => {
  const { work, at } = scratch(t);
  assert.doesNotThrow(check(work, at.whole));
  assert.doesNotThrow(check(work, at.shared), 'the shared fixture plan is whole');
});

test('a re-cut of a table-less plan is refused', (t) => {
  tempDeck(t);
  const { work, at } = scratch(t);
  assert.throws(check(work, at.tableless), refused('no ### 2.1 Edge cases table'));
  // A re-cut ticket's gate1 is refused the same way (L9): no mark exempts it.
  const { id } = postStored({ kind: 'ticket', title: 'The ticket', body: 'x', repo: work, state: 'red', recut: { from: at.whole, why: 're-cut check due', at: new Date().toISOString() } });
  takeLive(id);
  const post = () => callTool('deck_post', { kind: KIND_GATE1, title: 'Gate 1', body: `Changed since ${at.whole.slice(0, 7)}: §2.\nBase: pilot\nExpected size: 100 changed lines in 1 layer`, repo: work, artefact: ARTEFACT, sha: at.tableless, branch: 'design/x', locked: 1, slices: '| S1 |', sliceCount: 1, surface: false, ticket: id }, { lineageTimeout: GIT_SLOW_MS });
  assert.throws(post, refused('no ### 2.1 Edge cases table'));
  assert.equal(listItems().filter((item) => item.kind === KIND_GATE1).length, 0, 'no gate1 stored');
});
