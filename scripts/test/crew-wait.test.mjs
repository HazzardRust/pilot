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
import { fieldOf } from './lib/area-file.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
const agentSource = (name) => read(`agents/${name}.md`);
const toolsOf = (name) => (fieldOf(agentSource(name), 'tools') ?? '').split(',').map((t) => t.trim());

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

test('every crew agent that starts a background run holds a shell to wait on it in-turn', () => {
  assert.deepEqual(crewWithoutInTurnWait(), []);
});
