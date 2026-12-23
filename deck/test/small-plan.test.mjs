/**
 * S8 of self-right (spec 5; E12, A2): a plan of 1 or 2 slices is read as any other. Its gate2 carries the checks
 * table, and the yellow lane asks for its co-pilot. Pure, built by hand.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { ANSWER_PARTS } from '../gate2-answer.mjs';
import { gate2EvidenceGaps } from '../gate2-evidence.mjs';
import { lanesFrom } from '../lanes.mjs';

const REPO = 'D:/work/alpha';
const COUNTS = [1, 2, 3];
const TABLE_GAP = 'a gate2 with no walkthrough carries the checks table: | spec line | result | evidence |';

const ANSWER = ANSWER_PARTS.map((part) => `${part} plain.`).join('\n');
const LINES = `${ANSWER}\n\nVerdict: approve\nVerdict: approve\nVerdict: approve\nGate: 1210 pass, 0 fail\nSecurity: approve`;
const TABLE = '| spec line | result | evidence |\n| --- | --- | --- |\n| 1 | pass | node --test: 4 pass |';

const planned = (sliceCount) => ({ kind: 'ticket', id: 'itm_s1', title: 'S', repo: REPO, state: 'yellow', plan: { sliceCount, surface: false, gate1: 'itm_0', artefact: 'a.md' } });

test("a one-slice plan's gate2 needs the checks table", () => {
  for (const count of COUNTS) assert.deepEqual(gate2EvidenceGaps(planned(count), { body: LINES }), [TABLE_GAP], `${count} slices`);
});

test("a one-slice plan's gate2 with the table passes", () => {
  for (const count of COUNTS) assert.deepEqual(gate2EvidenceGaps(planned(count), { body: `${ANSWER}\n\n${TABLE}\n\nSecurity: approve` }), [], `${count} slices`);
});

test('the lane asks for a co-pilot', () => {
  for (const count of COUNTS) {
    const read = lanesFrom([planned(count)], REPO, { switching: {}, coPilot: null });
    assert.equal(read.refusal, 'yellow lane empty; itm_s1 is planned — deck_ticket co-pilot it first', `${count} slices`);
    assert.equal(read.coPilot, 'co-pilot: empty → next itm_s1', `${count} slices`);
  }
});

test('nothing is left behind', () => {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const files = execFileSync('git', ['ls-files', '-z', '--', 'deck', 'hooks', ':!deck/README.md'], { cwd: root, encoding: 'utf8', windowsHide: true }).split('\0').filter(Boolean);
  assert.ok(files.includes('deck/lanes.mjs') && files.includes('hooks/session-handoff.js'), 'the listing reached both trees');
  assert.deepEqual(files.filter((file) => /short[-_ ]?path/i.test(readFileSync(`${root}/${file}`, 'utf8'))), []);
});
