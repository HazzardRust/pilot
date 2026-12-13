/**
 * no-main-cut spec 7, A2: a crew agent that starts a background run waits on it in-turn with
 * repeated foreground `pilot wait-for --timeout 2.5` calls, so it never ends a turn with the run
 * live and its caller is never forced to take it back. Bash is the wait, so the tool pin is Bash;
 * the text pin is the command, not its wording.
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
const IN_TURN_WAIT = /`pilot wait-for [^`]*--timeout 2\.5`/;
const IN_TURN_DECK_WAIT = /`pilot wait --as [^`]*--timeout 2\.5`/;

/**
 * Crew agents whose background run is exempt, with the reason. The teacher and the auditor run
 * `pilot wait` on a deck thread and end their turn by design: main resumes them on its exit.
 */
const EXEMPT = new Set(['pilot-auditor', 'pilot-teacher']);

/** The crew agents whose body starts a background run but whose tools hold no shell to wait with, sorted. */
export function crewWithoutInTurnWait() {
  return fs
    .readdirSync(path.join(ROOT, 'agents'))
    .filter((file) => file.endsWith('.md'))
    .map((file) => file.slice(0, -'.md'.length))
    .filter((name) => !EXEMPT.has(name) && agentSource(name).includes('run_in_background'))
    .filter((name) => !toolsOf(name).includes('Bash'))
    .sort();
}

test('the implementer and the evidence runner wait on their own runs in-turn', () => {
  for (const name of ['pilot-implementer', 'pilot-evidence-runner']) {
    const body = agentSource(name).replace(/\s+/g, ' ');
    assert.match(body, IN_TURN_WAIT, `${name} names a foreground pilot wait-for --timeout 2.5 wait`);
  }
});

test('the analysts wait on their deck items in-turn for 2.5 minutes', () => {
  for (const name of ['pilot-problem-analyst', 'pilot-opportunity-analyst']) {
    const body = agentSource(name).replace(/\s+/g, ' ');
    assert.match(body, IN_TURN_DECK_WAIT, `${name} names a foreground pilot wait --timeout 2.5 wait`);
  }
});

test('every crew agent that starts a background run holds a shell to wait on it in-turn', () => {
  assert.deepEqual(crewWithoutInTurnWait(), []);
});

test('the rule gives a subagent an in-turn wait on a test run', () => {
  const waits = sectionOf(read('rules/orchestration.md'), 'Waits end by themselves');
  assert.ok(waits, 'the Waits end by themselves section exists');
  const bullets = waits.split('\n- ').slice(1).map((b) => b.replace(/\s+/g, ' '));
  const testRuns = bullets.filter((b) => /^A test run/.test(b));
  const subagent = testRuns.find((b) => /subagent/.test(b));
  assert.ok(subagent, 'the test-run guidance names a subagent');
  assert.match(subagent, IN_TURN_WAIT, 'and the pilot wait-for --timeout 2.5 wait for it');
});
