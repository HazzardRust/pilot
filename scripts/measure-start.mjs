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
 *   node scripts/measure-start.mjs --transcript <jsonl> [--json]   (a real session's start, transcriptStart)
 *
 * Chars are UTF-16 code units of the LF text, the unit a request transcript reports.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { split } from './measure-prompt.mjs';
import { measureRules } from './measure-rules.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const USAGE = 'usage: node scripts/measure-start.mjs [--root <dir> | --transcript <jsonl>] [--json]';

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

const RULES_FILE = /[\\/]\.claude[\\/]rules[\\/]/;
const sentLength = (record) => (record?.rendered ?? []).reduce((sum, block) => sum + (block.content ?? '').length, 0);

/**
 * The start a real session sent (spec 5): its transcript's first `api-request-shape` and the
 * first attachment of each kind, in chars as sent. system is every system block (the harness's
 * one-line prefix included); tools each tool's JSON; rules the `.claude/rules/` files of the
 * instructions attachment (CLAUDE.md is not ours); agentList, mcp and deferred each delta's
 * rendered text, its `<system-reminder>` frame included. ours = system + rules + agentList.
 */
export function transcriptStart(jsonlPath) {
  const records = readLf(jsonlPath).split('\n').flatMap((line, i) => {
    if (!line.trim()) return [];
    try {
      return [JSON.parse(line)];
    } catch {
      throw new Error(`${jsonlPath}:${i + 1} is not JSON`);
    }
  });
  const shape = records.find((record) => record.type === 'api-request-shape')?.shape;
  if (!shape) throw new Error(`${jsonlPath} has no api-request-shape record`);
  const attachment = (type) => records.find((record) => record.type === 'attachment' && record.attachment?.type === type);
  const system = (shape.system ?? []).reduce((sum, block) => sum + (block.text ?? '').length, 0);
  const tools = (shape.tools ?? []).reduce((sum, tool) => sum + JSON.stringify(tool).length, 0);
  const rules = (attachment('instructions')?.attachment.files ?? [])
    .filter((file) => RULES_FILE.test(file.path ?? '')).reduce((sum, file) => sum + (file.content ?? '').length, 0);
  const agentList = sentLength(attachment('agent_listing_delta'));
  return {
    system, tools, rules, agentList,
    mcp: sentLength(attachment('mcp_instructions_delta')),
    deferred: sentLength(attachment('deferred_tools_delta')),
    ours: system + rules + agentList,
  };
}

function parse(argv) {
  const args = { root: REPO, json: false, transcript: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--json') args.json = true;
    else if (argv[i] === '--root' && argv[i + 1] && !argv[i + 1].startsWith('--')) args.root = path.resolve(argv[++i]);
    else if (argv[i] === '--transcript' && argv[i + 1] && !argv[i + 1].startsWith('--')) args.transcript = path.resolve(argv[++i]);
    else return null;
  }
  return args;
}

const TRANSCRIPT_ROWS = [['system', 'system'], ['tools', 'tools'], ['rules', 'rules'], ['agentList', 'agent list'],
  ['mcp', 'MCP instructions'], ['deferred', 'deferred tools'], ['ours', 'ours (system + rules + agent list)']];

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = parse(process.argv.slice(2));
  if (!args) {
    console.error(USAGE);
    process.exit(2);
  }
  if (args.transcript) {
    let measured;
    try {
      measured = transcriptStart(args.transcript);
    } catch (error) {
      console.error(error.message);
      process.exit(1);
    }
    if (args.json) console.log(JSON.stringify(measured, null, 2));
    else console.log(['| Part | Chars |', '|---|---|', ...TRANSCRIPT_ROWS.map(([key, label]) => `| ${label} | ${measured[key]} |`)].join('\n'));
    process.exit(0);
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
