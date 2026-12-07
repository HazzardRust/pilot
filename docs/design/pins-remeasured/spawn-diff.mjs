#!/usr/bin/env node
/**
 * Joins saved `node scripts/gate.mjs --cost` outputs (pins-remeasured S4; spec 1a, 1b).
 *   diff <before.txt> <after.txt>   one row per file whose count changed, `<file> <before> <after> <delta>`, then
 *                                   `residual <n> (git <g>)`: the spawn line's growth that no row explains.
 *   drift <run1.txt> … <runN.txt>   one row per file whose count varies, `<file> <min> <max>`, then the spawn
 *                                   line's `total min <a> max <b> range <r> (git min … max … range …)`.
 * Each input is one gate run's output: its last `spawns <n> (node …, git …, other …)` line and the cost table after it.
 */
import fs from 'node:fs';

const SPAWN_LINE = /^spawns (\d+) \(node (\d+), git (\d+), other (\d+)\)$/;
const HEADER = /^file\s+s\s+tests\s+spawns\s+git\s+node\s+other$/;

/** One run: the spawn line's total and git, and each file's spawns and git from the last cost table. */
function readRun(file) {
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  const spawnAt = lines.findLastIndex((line) => SPAWN_LINE.test(line));
  const headAt = lines.findLastIndex((line) => HEADER.test(line));
  if (spawnAt < 0) throw new Error(`${file}: no spawns line`);
  if (headAt < spawnAt) throw new Error(`${file}: no cost table after the spawns line`);
  const [, total, , git] = lines[spawnAt].match(SPAWN_LINE).map(Number);
  const files = new Map();
  let closed = false;
  for (const line of lines.slice(headAt + 1)) {
    if (line.startsWith('total ')) {
      // A truncated table would read as a residual; its own total must be the spawn line's.
      if (!line.includes(` ${total} spawns (git ${git})`)) throw new Error(`${file}: table total disagrees with the spawns line: ${line}`);
      closed = true;
      break;
    }
    const cells = line.trim().split(/\s+/);
    if (cells.length < 7) throw new Error(`${file}: unreadable row: ${line}`);
    const [spawns, fileGit] = cells.slice(-4, -2).map(Number);
    files.set(cells.slice(0, -6).join(' '), { spawns, git: fileGit });
  }
  if (!closed) throw new Error(`${file}: cost table has no total line`);
  return { total, git, files };
}

const count = (run, file) => run.files.get(file) ?? { spawns: 0, git: 0 };
const names = (runs) => [...new Set(runs.flatMap((run) => [...run.files.keys()]))].sort();
const signed = (n) => `${n >= 0 ? '+' : ''}${n}`;

function diffRuns(before, after) {
  const rows = [];
  let explained = 0;
  let explainedGit = 0;
  for (const file of names([before, after])) {
    const [b, a] = [count(before, file), count(after, file)];
    if (b.spawns === a.spawns && b.git === a.git) continue;
    explained += a.spawns - b.spawns;
    explainedGit += a.git - b.git;
    rows.push(`${file} ${b.spawns} ${a.spawns} ${signed(a.spawns - b.spawns)}`);
  }
  rows.push(`residual ${after.total - before.total - explained} (git ${after.git - before.git - explainedGit})`);
  return rows;
}

function driftRuns(runs) {
  const spread = (values) => [Math.min(...values), Math.max(...values)];
  const rows = [];
  for (const file of names(runs)) {
    const [min, max] = spread(runs.map((run) => count(run, file).spawns));
    const [gmin, gmax] = spread(runs.map((run) => count(run, file).git));
    if (min !== max || gmin !== gmax) rows.push(`${file} ${min} ${max}${gmin === gmax ? '' : ` (git ${gmin} ${gmax})`}`);
  }
  const [min, max] = spread(runs.map((run) => run.total));
  const [gmin, gmax] = spread(runs.map((run) => run.git));
  rows.push(`total min ${min} max ${max} range ${max - min} (git min ${gmin} max ${gmax} range ${gmax - gmin})`);
  return rows;
}

const [mode, ...paths] = process.argv.slice(2);
try {
  const runs = paths.map(readRun);
  let rows;
  if (mode === 'diff' && runs.length === 2) rows = diffRuns(...runs);
  else if (mode === 'drift' && runs.length >= 2) rows = driftRuns(runs);
  else throw new Error('usage: spawn-diff.mjs diff <before.txt> <after.txt> | drift <run1.txt> … <runN.txt>');
  process.stdout.write(`${rows.join('\n')}\n`);
} catch (err) {
  process.stderr.write(`spawn-diff: ${err.message}\n`);
  process.exitCode = 1;
}
