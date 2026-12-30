/**
 * The deck's land child as the store records it (never-stuck spec 21, 22): its land dir, its pid on the running landing,
 * the steps its clock file tells the thread, and the read-only probe of whether a recorded pid is still that child. Beside `deck/store-items.mjs`, at its size bar.
 */

import fs from 'node:fs';
import path from 'node:path';

import { EVENT } from '../hooks/lib/deck-events.js';
import { STEPS, clockLines } from '../scripts/limited-run.mjs';
import { processTable } from './procs.mjs';
import { readDeck, writeDeck } from './store-core.mjs';
import { storeDir } from './store-dir.mjs';
import { deckLine } from './store-stage.mjs';

/** The directory a landing's child writes its output to: the deck's own, never the worktree land runs in. */
export const landDir = (gate2Id) => path.join(storeDir(), 'landings', gate2Id);

/** The clock of `gate2Id`'s landing, which land's test runs and slot waits touch (landing-fixes A13), and write its steps to (A15). */
export const clockOf = (gate2Id) => path.join(landDir(gate2Id), 'clock');

/** The whole lines in `gate2Id`'s clock, one still being written left out, read off main; none when it cannot be read. */
export async function readClock(gate2Id) {
  try {
    return (await fs.promises.readFile(clockOf(gate2Id), 'utf8')).split('\n').slice(0, -1);
  } catch {
    return [];
  }
}

/**
 * Each step among `lines`, the clock file's own, that no earlier look posted, as a quiet line on the thread of a running landing; any
 * other text there is dropped (landing-fixes L10, A15). How far the file was read is stored in the lines' own write, so
 * a restarted deck repeats none. Answers whether a line was posted. Never throws: the next look tries again.
 */
export function postSteps(gate2Id, lines = clockLines(clockOf(gate2Id))) {
  try {
    if (lines.length === 0) return false;
    const deck = readDeck();
    const item = deck.items.find(({ id }) => id === gate2Id);
    const read = item?.landing?.steps ?? 0;
    if (item?.landing?.state !== 'running' || lines.length <= read) return false;
    const steps = lines.slice(read).filter((line) => Object.hasOwn(STEPS, line));
    item.landing.steps = lines.length;
    for (const step of steps) item.replies.push(deckLine(deck, EVENT.landingProgress, STEPS[step], new Date().toISOString()));
    writeDeck(deck);
    return steps.length > 0;
  } catch (err) {
    console.error(`[deck] the steps of the landing ${gate2Id} could not be posted:`, err?.message ?? err);
    return false;
  }
}

/** Whether `pid` is a live process: signal 0 sends nothing, and EPERM is a live process this one may not signal. */
export function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid < 2) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

/** How far a process's start may stand from its landing's `startedAt` and still be that landing's child. */
const START_SLACK_MS = 60_000;

/**
 * Whether a landing's pid is still the deck's land child: live, node running an absolute `bin/pilot.mjs` with `land`, a small
 * job's `--signed <sha>` after it, as its arguments, started when the landing did, so a reused pid is never taken for it. A table that cannot be read throws.
 */
export function landChildOf(landing, { table = processTable, now = Date.now(), alive = pidAlive } = {}) {
  if (!alive(landing?.pid)) return false;
  const row = table().find((p) => p.pid === landing.pid);
  if (!row || !/^node(\.exe)?$/i.test(row.name)) return false;
  const argv = [...String(row.command).matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2]);
  const at = argv.findIndex((word, i) => i > 0 && !word.startsWith('-'));
  const script = String(argv[at] ?? '').replaceAll('\\', '/');
  if (!/^([A-Za-z]:)?\//.test(script) || !script.endsWith('/bin/pilot.mjs')) return false;
  if (!/^land(?: --signed [0-9a-f]{40,64})?$/.test(argv.slice(at + 1).join(' '))) return false;
  return Math.abs(now - row.ageS * 1000 - Date.parse(landing.startedAt)) <= START_SLACK_MS;
}

/** The spawned child's pid on a landing `beginLanding` stored running a moment before, so a restarted deck finds it; on `held` where the caller just wrote it. */
export function holdLanding(gate2Id, pid, held) {
  if (!Number.isInteger(pid)) return;
  const deck = held ?? readDeck();
  const landing = deck.items.find((item) => item.id === gate2Id)?.landing;
  if (landing?.state !== 'running') return;
  landing.pid = pid;
  landing.startedAt = new Date().toISOString(); // land's own start: a recreated worktree can come minutes after the press
  writeDeck(deck);
}
