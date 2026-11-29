/**
 * no-main-cut spec 7, A2: a crew agent that starts a background run holds a tool to wait on
 * it in-turn, so it never ends a turn with the run live and its co-pilot is never forced to
 * hand back. Tool lists and one structural line of the rule; the wording is not pinned.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fieldOf, sectionOf } from './lib/area-file.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
const agentSource = (name) => read(`agents/${name}.md`);
const toolsOf = (name) => (fieldOf(agentSource(name), 'tools') ?? '').split(',').map((t) => t.trim());
const IN_TURN_WAIT = ['TaskOutput', 'Monitor'];

/**
 * Crew agents whose background run is exempt, with the reason. The teacher and the auditor run
 * `pilot wait` on a deck thread and end their turn by design: main resumes them on its exit.
 * The evidence runner is a short Haiku helper whose exact tool list another pin owns
 * (pilot-agents.test.mjs); its forced hand-back to the fundamentalist is a follow-up.
 */
const EXEMPT = new Set(['pilot-auditor', 'pilot-evidence-runner', 'pilot-teacher']);

/** The crew agents whose body starts a background run but whose tools hold no in-turn wait, sorted. */
export function crewWithoutInTurnWait() {
  return fs
    .readdirSync(path.join(ROOT, 'agents'))
    .filter((file) => file.endsWith('.md'))
    .map((file) => file.slice(0, -'.md'.length))
    .filter((name) => !EXEMPT.has(name) && agentSource(name).includes('run_in_background'))
    .filter((name) => !toolsOf(name).some((tool) => IN_TURN_WAIT.includes(tool)))
    .sort();
}

test('the implementer can wait in-turn', () => {
  assert.ok(toolsOf('pilot-implementer').includes('TaskOutput'), 'pilot-implementer tools hold TaskOutput');
});

test('every crew agent that starts a background run holds a tool to wait on it in-turn', () => {
  assert.deepEqual(crewWithoutInTurnWait(), []);
});

test('the rule gives a subagent an in-turn wait on a test run', () => {
  const waits = sectionOf(read('rules/orchestration.md'), 'Waits end by themselves');
  assert.ok(waits, 'the Waits end by themselves section exists');
  const bullets = waits.split('\n- ').slice(1).map((b) => b.replace(/\s+/g, ' '));
  const testRuns = bullets.filter((b) => /^A test run/.test(b));
  const subagent = testRuns.find((b) => /subagent/.test(b));
  assert.ok(subagent, 'the test-run guidance names a subagent');
  assert.ok(IN_TURN_WAIT.some((tool) => subagent.includes(tool)), 'and an in-turn wait tool for it');
});
