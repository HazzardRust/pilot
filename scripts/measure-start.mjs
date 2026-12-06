#!/usr/bin/env node
/**
 * The start text (smaller-start-prompt spec 1, L14): the chars of ours a fresh pilot's first
 * request carries, in three parts.
 *
 * - pilot: the agents/pilot.md body after its frontmatter (`--agent` sends it as the system prompt).
 * - rules: every always-loaded rules file, as measure-rules.mjs picks them (no `paths:`).
 * - agentList: one line per entry of pilot.md's `Agent(...)` tool, as the harness lists it,
 *   `- pilot:<name>: <description> (Tools: <tools>)`, joined by newlines; `Explore` is the
 *   harness's own and is left out.
 *
 *   node scripts/measure-start.mjs [--root <dir>] [--json]
 *
 * Chars are UTF-16 code units of the LF text, the unit a request transcript reports.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { split } from './measure-prompt.mjs';
import { measureRules } from './measure-rules.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const USAGE = 'usage: node scripts/measure-start.mjs [--root <dir>] [--json]';

const readLf = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');

/** The value of a one-line frontmatter key, or throws naming the file. */
function field(front, key, file) {
  const line = front.find((entry) => entry.startsWith(`${key}:`));
  if (line === undefined) throw new Error(`${file} has no "${key}:" in its frontmatter`);
  return line.slice(key.length + 1).trim();
}

function agentList(root, front) {
  const spawnable = /\bAgent\(([^)]*)\)/.exec(field(front, 'tools', 'agents/pilot.md'));
  if (!spawnable) return '';
  return spawnable[1].split(',').map((entry) => entry.trim()).filter((entry) => entry && entry !== 'Explore')
    .map((entry) => {
      const name = entry.replace(/^pilot:/, '');
      if (!/^[\w-]+$/.test(name)) throw new Error(`agents/pilot.md lists "${entry}", not an agent name`);
      const rel = `agents/${name}.md`;
      const { front: agent } = split(readLf(path.join(root, rel)));
      return `- pilot:${name}: ${field(agent, 'description', rel)} (Tools: ${field(agent, 'tools', rel)})`;
    })
    .join('\n');
}

export function startText({ root = REPO } = {}) {
  const { front, body } = split(readLf(path.join(root, 'agents', 'pilot.md')));
  const rulesDir = path.join(root, 'rules');
  const rules = measureRules(rulesDir).always.files.reduce((sum, rel) => sum + readLf(path.join(rulesDir, rel)).length, 0);
  const pilot = body.length;
  const list = agentList(root, front).length;
  return { pilot, rules, agentList: list, total: pilot + rules + list };
}

function parse(argv) {
  const args = { root: REPO, json: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--json') args.json = true;
    else if (argv[i] === '--root' && argv[i + 1] && !argv[i + 1].startsWith('--')) args.root = path.resolve(argv[++i]);
    else return null;
  }
  return args;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = parse(process.argv.slice(2));
  if (!args) {
    console.error(USAGE);
    process.exit(2);
  }
  if (!fs.existsSync(path.join(args.root, 'agents', 'pilot.md'))) {
    console.error(`no agents/pilot.md under ${args.root}`);
    process.exit(1);
  }
  const measured = startText({ root: args.root });
  if (args.json) console.log(JSON.stringify(measured, null, 2));
  else {
    console.log('| Part | Chars |\n|---|---|');
    console.log(`| pilot.md body | ${measured.pilot} |`);
    console.log(`| always-loaded rules | ${measured.rules} |`);
    console.log(`| agent list | ${measured.agentList} |`);
    console.log(`| total | ${measured.total} |`);
  }
}
