/**
 * S1 of walkthrough-surface (spec 6): one module reads a gate2's evidence; a ticket without a plan has no gaps.
 * Every planned gate2 here opens with its plain answer (plain-words S2), the evidence below a `## Checks` line.
 */

import { gitFixture } from '../../scripts/test/lib/git-fixture.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

import { ANSWER_PARTS } from '../gate2-answer.mjs';
import { seed } from '../../scripts/test/lib/seed.mjs';
import { featureChangedNames, gate2EvidenceGaps, pathTriggerHits, securityValueGap } from '../gate2-evidence.mjs';

const answered = (checks) => `${ANSWER_PARTS.map((part) => `${part} plain.`).join('\n')}\n\n## Checks\n${checks}`;
const checked = (last) => answered(`| spec line | result | evidence |\n| --- | --- | --- |\n| 1 | pass | node --test: 12 pass |\n\n${last}`);

test('a ticket with no plan has no gaps', () => {
  assert.deepEqual(gate2EvidenceGaps({}, { body: 'anything' }), []);
});

// cloudflare-security-audit S4 (spec 9, A8): every gate2 says what the per-ticket security review found.
const SECURITY_GAP = 'a gate2 carries a Security: line, the feature\'s security verdict or `not triggered`';

test('a gate2 with its checks table and no Security line is refused', () => {
  const ticket = { plan: { sliceCount: 1, surface: false } };
  assert.deepEqual(gate2EvidenceGaps(ticket, { body: checked('') }), [SECURITY_GAP]);
});

test('a gate2 with its walkthrough and no Security line is refused', () => {
  const ticket = { plan: { sliceCount: 6, surface: true } };
  assert.deepEqual(gate2EvidenceGaps(ticket, { body: answered('QA walked it.'), walkthrough: 'itm_0123abcd' }), [SECURITY_GAP]);
});

test('a gate2 with Security: not triggered on docs only passes', () => {
  const short = { plan: { sliceCount: 1, surface: false } };
  const full = { plan: { sliceCount: 6, surface: true } };
  const docsOnly = () => ['docs/x.md'];
  assert.deepEqual(pathTriggerHits(docsOnly()), []);
  assert.deepEqual(gate2EvidenceGaps(short, { body: checked('Security: not triggered') }, docsOnly), []);
  assert.deepEqual(gate2EvidenceGaps(full, { body: answered('QA walked it.\nSecurity: not triggered'), walkthrough: 'itm_0123abcd' }, docsOnly), []);
});

test('a gate2 with an empty Security line is refused', () => {
  const ticket = { plan: { sliceCount: 1, surface: false } };
  assert.deepEqual(gate2EvidenceGaps(ticket, { body: checked('Security:') }), [SECURITY_GAP]);
});

// cloudflare-security-audit S6 (spec 12): the path half of the trigger is the deck's, not the co-pilot's say.
const PLANNED = { plan: { sliceCount: 1, surface: false } };
const NOT_TRIGGERED = checked('Security: not triggered');

test('a gate2 saying not triggered on a diff changing agents/ is refused naming the path', () => {
  const gap = 'a gate2 says `Security: not triggered` while the feature diff changes agents/x.md: run the security review';
  assert.deepEqual(gate2EvidenceGaps(PLANNED, { body: NOT_TRIGGERED }, () => ['docs/x.md', 'agents/x.md']), [gap]);
  assert.deepEqual(gate2EvidenceGaps(PLANNED, { body: NOT_TRIGGERED.replace('not triggered', 'NOT Triggered') }, () => ['agents/x.md']), [gap]);
});

test('the path trigger reads agent configuration, and not an app hook or a file named agents', () => {
  const hits = ['hooks/a.mjs', '.claude/hooks/h.mjs', 'skills/s/SKILL.md', '.claude/agents/r.md', 'plugins/p/agents/a.md', 'x/.claude/settings.local.json', 'settings.json', '.mcp.json', 'sub/CLAUDE.md', 'Agents/x.md', 'claude.md'];
  const misses = ['src/hooks/useX.ts', 'deck/agents.mjs', 'README.md'];
  assert.deepEqual(pathTriggerHits([...misses, ...hits]), hits);
});

test('the diff reader refuses a base or sha that is not a plain ref before git runs', () => {
  assert.throws(() => featureChangedNames('.', '--output=x', 'abc1234'), /names no base/);
  assert.throws(() => featureChangedNames('.', 'main..evil', 'abc1234'), /names no base/);
  assert.throws(() => featureChangedNames('.', 'main', '--stat'), /names no sha/);
  assert.throws(() => featureChangedNames('', 'main', 'abc1234'), /names no repository/);
});

test("the feature diff is read against the remote's copy of its base", (t) => {
  const { work, old, tip } = gitFixture(t, 'gate2-evidence:bases', (dir) => {
    const { origin, sha } = seed(dir, [
      { branch: 'main', files: { 'a.txt': 'a\n' }, message: 'main' },
      { branch: 'pilot', from: 'main', files: { 'agents/k.md': "another feature's\n" }, message: 'another feature lands' },
      { branch: 'feat/x', from: 'pilot', files: { 'x.txt': 'x\n' }, message: 'the feature' },
    ]);
    const work = path.join(dir, 'work');
    execFileSync('git', ['clone', '-q', '-b', 'feat/x', origin, work]);
    return { work, old: sha.main, tip: sha['feat/x'] };
  });
  const inWork = (...args) => execFileSync('git', args, { cwd: work });
  assert.deepEqual(featureChangedNames(work, 'pilot', tip), ['x.txt'], 'no local base');
  inWork('branch', '-q', 'pilot', old);
  assert.deepEqual(featureChangedNames(work, 'pilot', tip), ['x.txt'], 'a stale local base');
  inWork('update-ref', '-d', 'refs/remotes/origin/pilot');
  assert.deepEqual(featureChangedNames(work, 'pilot', tip), ['agents/k.md', 'x.txt'], 'no remote copy: the local one');
  inWork('branch', '-q', '-D', 'pilot');
  assert.throws(() => featureChangedNames(work, 'pilot', tip), /git diff pilot\.\.\.[0-9a-f]{7} failed/);
});

test('a malformed Security value is refused with the grammar', () => {
  const grammar = 'a gate2\'s Security: value is `approve | warn | block`, optionally `, <n> kept`, or `not triggered`';
  assert.equal(securityValueGap('TODO'), grammar);
  assert.equal(securityValueGap('approve, kept'), grammar);
  for (const good of ['warn', 'APPROVE', 'block, 2 kept', 'not triggered']) assert.equal(securityValueGap(good), null, good);
  assert.deepEqual(gate2EvidenceGaps(PLANNED, { body: checked('Security: TODO') }), [grammar]);
});

test('an unreadable feature diff is a gap, never a pass', () => {
  const unread = 'a gate2 says `Security: not triggered` and the feature diff could not be read (git failed): run the security review or post again';
  assert.deepEqual(gate2EvidenceGaps(PLANNED, { body: NOT_TRIGGERED }, () => { throw new Error('git failed'); }), [unread]);
  assert.deepEqual(gate2EvidenceGaps(PLANNED, { body: NOT_TRIGGERED }), [unread.replace('git failed', 'no reader')]);
});

test('a reviewed gate2 does not read the diff', () => {
  assert.deepEqual(gate2EvidenceGaps(PLANNED, { body: checked('Security: approve') }, () => { throw new Error('read'); }), []);
});
