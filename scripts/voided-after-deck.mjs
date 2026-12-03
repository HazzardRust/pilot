#!/usr/bin/env node
/**
 * The voided-call rate after a deck call (author-passthrough spec 4, A4): over a window of Claude
 * Code transcripts, how many calls issued in the same response as a deck call, after it, came back
 * with auto mode's no-verdict void, beside the same count for calls issued before it.
 *
 *   node scripts/voided-after-deck.mjs <projects dir> --since <iso> [--until <iso>]
 *   -> { files, after: { n, nv }, before: { n, nv }, rate }
 *
 * `rate` is after.nv / after.n (null when n is 0). Every `.jsonl` under the directory is read,
 * subagent transcripts included; a call counts when its timestamp lies in [since, until). Reads only,
 * writes nothing but stdout. Exit 0 on a count; a bad argument exits 2.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';

const DECK_PREFIX = 'mcp__plugin_pilot_deck__deck_';
const VOID_TEXTS = ['gave no verdict', 'another call in this response was changed'];

const parse = (line) => {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
};

/** A tool_result's text, whether its content is a string or a list of text blocks. */
const resultText = (block) =>
  typeof block.content === 'string'
    ? block.content
    : Array.isArray(block.content)
      ? block.content.map((part) => (typeof part?.text === 'string' ? part.text : '')).join('\n')
      : '';

const isVoid = (text) => VOID_TEXTS.every((needle) => text.includes(needle));

/**
 * Tool calls grouped by assistant message id, in order; in each response holding a deck call, every
 * call that is not itself a deck call is counted after or before the first one, and as voided (nv)
 * when its result carries the void text.
 */
export function countVoided(lines) {
  const responses = new Map(); // message id -> tool_use blocks, in order
  const seen = new Set();
  const results = new Map(); // tool_use id -> result text
  for (const line of lines) {
    if (!line) continue;
    const entry = parse(line);
    const content = entry?.message?.content;
    if (!Array.isArray(content)) continue;
    if (entry.type === 'assistant' && typeof entry.message.id === 'string') {
      for (const block of content) {
        if (block?.type !== 'tool_use' || seen.has(block.id)) continue;
        seen.add(block.id);
        if (!responses.has(entry.message.id)) responses.set(entry.message.id, []);
        responses.get(entry.message.id).push(block);
      }
    } else if (entry.type === 'user') {
      for (const block of content) {
        if (block?.type === 'tool_result' && typeof block.tool_use_id === 'string') results.set(block.tool_use_id, resultText(block));
      }
    }
  }
  const counts = { after: { n: 0, nv: 0 }, before: { n: 0, nv: 0 } };
  for (const calls of responses.values()) {
    const isDeck = (call) => typeof call.name === 'string' && call.name.startsWith(DECK_PREFIX);
    const first = calls.findIndex(isDeck);
    if (first === -1) continue;
    calls.forEach((call, i) => {
      if (isDeck(call)) return;
      const side = i > first ? counts.after : counts.before;
      side.n += 1;
      if (isVoid(results.get(call.id) ?? '')) side.nv += 1;
    });
  }
  return counts;
}

/** Every `.jsonl` under `dir`, recursively. */
function transcripts(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.jsonl'))
    .map((entry) => path.join(entry.parentPath ?? entry.path, entry.name));
}

function main() {
  let since;
  let until;
  let dir;
  try {
    const { values, positionals } = parseArgs({ options: { since: { type: 'string' }, until: { type: 'string' } }, allowPositionals: true });
    if (positionals.length !== 1) throw new Error('name one projects directory');
    if (values.since === undefined) throw new Error('--since <iso> is required');
    since = Date.parse(values.since);
    until = values.until === undefined ? Infinity : Date.parse(values.until);
    if (Number.isNaN(since) || Number.isNaN(until)) throw new Error('--since and --until take an ISO date');
    dir = positionals[0];
    if (!statSync(dir).isDirectory()) throw new Error(`${dir} is not a directory`);
  } catch (err) {
    process.stderr.write(`voided-after-deck: ${err.message}\n`);
    process.exit(2);
  }
  // The window bounds the calls; a result is kept whenever it lands, so a call at the edge keeps its verdict.
  const inWindow = (line) => {
    const entry = parse(line);
    if (entry?.type === 'user') return true;
    const at = Date.parse(entry?.timestamp);
    return at >= since && at < until;
  };
  const total = { after: { n: 0, nv: 0 }, before: { n: 0, nv: 0 } };
  let files = 0;
  for (const file of transcripts(dir)) {
    // A transcript last written before the window opened holds no line inside it.
    if (statSync(file).mtimeMs < since) continue;
    files += 1;
    const text = readFileSync(file, 'utf8');
    if (!text.includes(DECK_PREFIX)) continue;
    const counts = countVoided(text.split('\n').filter(inWindow));
    for (const side of ['after', 'before']) {
      total[side].n += counts[side].n;
      total[side].nv += counts[side].nv;
    }
  }
  const rate = total.after.n === 0 ? null : total.after.nv / total.after.n;
  process.stdout.write(`${JSON.stringify({ files, ...total, rate })}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
