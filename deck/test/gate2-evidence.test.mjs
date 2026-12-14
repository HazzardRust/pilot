/**
 * S1 of walkthrough-surface (spec 6): one module reads a gate2's evidence. `gate2EvidenceGaps` is the short-path
 * check moved behind its new name; a ticket without a short plan has no gaps. Every planned gate2 here opens with
 * its plain answer (plain-words S2), the evidence below a `## Checks` line.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { ANSWER_PARTS } from '../gate2-answer.mjs';
import { featureChangedNames, gate2EvidenceGaps, pathTriggerHits, securityValueGap } from '../gate2-evidence.mjs';

const answered = (checks) => `${ANSWER_PARTS.map((part) => `${part} plain.`).join('\n')}\n\n## Checks\n${checks}`;

test('a short-path gate2 missing its Gate line is a gap', () => {
  const ticket = { plan: { sliceCount: 2 } };
  const body = answered('Verdict: S1 clean\nVerdict: S2 clean\nSecurity: approve');
  assert.deepEqual(gate2EvidenceGaps(ticket, { body }), ["a short-path gate2 carries a Gate: line, the slice gate's pass and fail counts"]);
});

test('a ticket with no plan has no gaps', () => {
  assert.deepEqual(gate2EvidenceGaps({}, { body: 'anything' }), []);
});

// cloudflare-security-audit S4 (spec 9, A8): every gate2 says what the per-ticket security review found.
const SECURITY_GAP = 'a gate2 carries a Security: line, the feature\'s security verdict or `not triggered`';

test('a short-path gate2 without a Security line is refused', () => {
  const ticket = { plan: { sliceCount: 1, surface: false } };
  assert.deepEqual(gate2EvidenceGaps(ticket, { body: answered('Verdict: S1 clean\nGate: 12 pass, 0 fail') }), [SECURITY_GAP]);
});

test('a full-path gate2 without a Security line is refused', () => {
  const ticket = { plan: { sliceCount: 6, surface: true } };
  assert.deepEqual(gate2EvidenceGaps(ticket, { body: answered('QA walked it.'), walkthrough: 'itm_0123abcd' }), [SECURITY_GAP]);
});

test('a gate2 with Security: not triggered on docs only passes', () => {
  const short = { plan: { sliceCount: 1, surface: false } };
  const full = { plan: { sliceCount: 6, surface: true } };
  const docsOnly = () => ['docs/x.md'];
  assert.deepEqual(pathTriggerHits(docsOnly()), []);
  assert.deepEqual(gate2EvidenceGaps(short, { body: answered('Verdict: S1 clean\nGate: 12 pass, 0 fail\nSecurity: not triggered') }, docsOnly), []);
  assert.deepEqual(gate2EvidenceGaps(full, { body: answered('QA walked it.\nSecurity: not triggered'), walkthrough: 'itm_0123abcd' }, docsOnly), []);
});

test('a gate2 with an empty Security line is refused', () => {
  const ticket = { plan: { sliceCount: 1, surface: false } };
  assert.deepEqual(gate2EvidenceGaps(ticket, { body: answered('Verdict: S1 clean\nGate: 12 pass, 0 fail\nSecurity:') }), [SECURITY_GAP]);
});

// cloudflare-security-audit S6 (spec 12): the path half of the trigger is the deck's, not the co-pilot's say.
const SHORT = { plan: { sliceCount: 1, surface: false } };
const NOT_TRIGGERED = answered('Verdict: S1 clean\nGate: 12 pass, 0 fail\nSecurity: not triggered');

test('a gate2 saying not triggered on a diff changing agents/ is refused naming the path', () => {
  const gap = 'a gate2 says `Security: not triggered` while the feature diff changes agents/x.md: run the security review';
  assert.deepEqual(gate2EvidenceGaps(SHORT, { body: NOT_TRIGGERED }, () => ['docs/x.md', 'agents/x.md']), [gap]);
  assert.deepEqual(gate2EvidenceGaps(SHORT, { body: NOT_TRIGGERED.replace('not triggered', 'NOT Triggered') }, () => ['agents/x.md']), [gap]);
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

test('a malformed Security value is refused with the grammar', () => {
  const grammar = 'a gate2\'s Security: value is `approve | warn | block`, optionally `, <n> kept`, or `not triggered`';
  assert.equal(securityValueGap('TODO'), grammar);
  assert.equal(securityValueGap('approve, kept'), grammar);
  for (const good of ['warn', 'APPROVE', 'block, 2 kept', 'not triggered']) assert.equal(securityValueGap(good), null, good);
  assert.deepEqual(gate2EvidenceGaps(SHORT, { body: answered('Verdict: S1 clean\nGate: 12 pass, 0 fail\nSecurity: TODO') }), [grammar]);
});

test('an unreadable feature diff is a gap, never a pass', () => {
  const unread = 'a gate2 says `Security: not triggered` and the feature diff could not be read (git failed): run the security review or post again';
  assert.deepEqual(gate2EvidenceGaps(SHORT, { body: NOT_TRIGGERED }, () => { throw new Error('git failed'); }), [unread]);
  assert.deepEqual(gate2EvidenceGaps(SHORT, { body: NOT_TRIGGERED }), [unread.replace('git failed', 'no reader')]);
});

test('a reviewed gate2 does not read the diff', () => {
  assert.deepEqual(gate2EvidenceGaps(SHORT, { body: answered('Verdict: S1 clean\nGate: 12 pass, 0 fail\nSecurity: approve') }, () => { throw new Error('read'); }), []);
});
