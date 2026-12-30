/**
 * `pilot analytics <slug> --compare` (build-in-layers spec 8, A7): a run's time, usage and faults beside past features
 * of similar size, as Markdown for the closing report's `Findings:` reply. A command only, never the deck: `readRun`
 * takes seconds a run. It prints figures and run slugs, never prompt or reply text (ADR 0042).
 */

import fs from 'node:fs';
import path from 'node:path';

import { callLogDir } from './call-log.mjs';
import { gateSpans } from './run-times.mjs';
import { isSlug } from './runs.mjs';
import { identifierOf } from './status.mjs';
import { readRun } from './transcripts.mjs';
import { git, storedRecords, storedRun } from '../scripts/plan-home.mjs';
import { expectedSize } from '../scripts/plan-size.mjs';
import { LOCK_FILES } from '../scripts/repo-tools.mjs';
import { CALLS_FILE, reviewRow } from '../scripts/review-stats.mjs';

/** The most past features read, the newest: each takes `readRun` 8 to 25 s. */
const MOST_PAST = 5;
/** The layer-built features whose reports the user decides on slices from (spec 8). */
const LAYERS_COUNTED = 5;
const NOT_COUNTED = ['docs/design', 'vendor', ...LOCK_FILES];

const count = (n) => n.toLocaleString('en-US');
const hours = (ms) => {
  const minutes = Math.round(ms / 60_000);
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
};
const sum = (values) => values.reduce((a, b) => a + b, 0);

const isBuilder = (agent) => agent.role === 'pilot-implementer';

/** Every run record kept in the checkout or the run store, with its folder, by slug; the checkout's wins, as `pilot analytics` reads it. */
function recordsOf(cwd) {
  const design = path.join(cwd, 'docs', 'design');
  const inRepo = (fs.existsSync(design) ? fs.readdirSync(design) : []).filter(isSlug).flatMap((slug) => {
    try {
      return [{ slug, dir: path.join(design, slug), record: JSON.parse(fs.readFileSync(path.join(design, slug, 'run.json'), 'utf8')) }];
    } catch {
      return []; // a folder with no record, or one a hand edit broke
    }
  });
  const stored = storedRecords(cwd);
  const root = stored.length ? path.dirname(storedRun(cwd, stored[0].slug)) : null;
  const inStore = stored.map((record) => ({ slug: record.slug, dir: path.join(root, record.slug), record, stored: true }));
  return new Map([...inStore, ...inRepo].map((run) => [run.slug, { ...run, record: { ...run.record, slug: run.slug } }]));
}

/** The refs a run's commits are read from: HEAD, and its base and own branch, local or fetched, since the pilot may stand on another. */
function refsOf(cwd, record) {
  const names = [record.base, record.branch].filter((name) => typeof name === 'string' && name);
  const refs = names.length ? git(cwd, ['for-each-ref', '--format=%(refname)', ...names.flatMap((name) => [`refs/heads/${name}`, `refs/remotes/*/${name}`])]) : '';
  return ['HEAD', ...refs.split('\n').filter(Boolean)];
}

/**
 * Per feature, by the slug its commits' subjects carry: its changed lines, when the last was committed, and each
 * commit's trailer lines. A merge repeats its commits' changes, so it counts none, but an integrate's carries review lines.
 */
function commitsOf(cwd, refs) {
  const bySlug = new Map();
  const read = (args, take) => {
    for (const commit of git(cwd, ['log', ...args]).split('\x1e').slice(1)) {
      const [date, subject, text] = commit.split('\x1f');
      const slug = /^(?:wip: )?[a-z]+\(([^)]+)\)!?: /.exec(subject)?.[1];
      if (!slug) continue;
      if (!bySlug.has(slug)) bySlug.set(slug, { lines: 0, last: 0, trailers: [] });
      take(bySlug.get(slug), text.split('\n').map((line) => line.trim()), Number(date));
    }
  };
  read(['--no-merges', '--numstat', '--format=%x1e%ct%x1f%s%x1f', ...refs, '--', ':(top)', ...NOT_COUNTED.map((at) => `:(top,exclude)${at}`)], (feature, lines, date) => {
    feature.lines += sum(lines.map((line) => /^(\d+)\t(\d+)\t/.exec(line)).filter(Boolean).map((m) => Number(m[1]) + Number(m[2])));
    feature.last = Math.max(feature.last, date);
  });
  read(['--format=%x1e%ct%x1f%s%x1f%(trailers:only,unfold)', ...refs, '--'], (feature, lines) => {
    feature.trailers.push(lines);
  });
  return bySlug;
}

/** The reviewer whose row also holds a finding of this source, so the two are never both counted. */
const ROW_OF_SOURCE = { security: 'pilot:security-reviewer', reviewer: 'pilot:bug-finder' };

/** Whether one commit's or part's trailer lines name a review whose count they do not hold: fewer `Review:` rows than reviews, or an unreadable one. */
function lacksCount(lines) {
  const rows = lines.filter((line) => line.startsWith('Review: ')).map(reviewRow);
  return rows.includes(null) || rows.filter((one) => one.reviewer !== 'validator').length < lines.filter((line) => line.startsWith('Reviewed-by: ')).length;
}

/**
 * The faults fixed in a run's reviews, from its `Review:` rows, and those only its findings hold; null for a half
 * the run did not record: no row, or findings that are absent, in an older record's words, or not yet resolved.
 * `partial` when some of its reviews have no count. A `stored` run's commits name their reviews and leave the counts
 * to its record (`publicTrailers`), so they lack nothing while the record names each review as often as they do.
 */
function faultsOf(record, committed, stored) {
  const recorded = Object.values(record.trailers ?? {}).flatMap((slice) => (Array.isArray(slice?.lines) ? [slice.lines] : []));
  const trailers = [...committed, ...recorded];
  // By count, not by words: two reviews often read the same, and a slice sent again replaces its earlier record.
  const timesIn = (lines, name) => lines.filter((line) => line === name).length;
  const named = committed.flat().filter((line) => line.startsWith('Reviewed-by: '));
  const unrecorded = named.some((line) => timesIn(named, line) > timesIn(recorded.flat(), line));
  // A validator checks a finding its reviewer's row already counts.
  const rows = [...new Set(trailers.flat())].map(reviewRow).filter((one) => one && one.reviewer !== 'validator');
  const inRows = (reviewer) => sum(rows.filter((one) => one.reviewer === reviewer).map((one) => one.fixed));
  const { findings } = record;
  const isText = (value) => typeof value === 'string'; // an older finding is a string, and every string has a `fixed` method
  const resolved = Array.isArray(findings) && findings.every((one) => one?.decision === 'dropped' || isText(one?.fixed) || isText(one?.notFixed));
  const fixed = Object.groupBy(resolved ? findings.filter((one) => isText(one.fixed)) : [], (one) => one.source);
  return {
    reviews: rows.length ? sum(rows.map((one) => one.fixed)) : null,
    partial: stored ? unrecorded || recorded.some(lacksCount) : trailers.some(lacksCount),
    after: resolved ? sum(Object.entries(fixed).map(([source, found]) => Math.max(0, found.length - inRows(ROW_OF_SOURCE[source])))) : null,
  };
}

/**
 * The agents of run `slug`, without the pilot. A session often directs several runs, so an agent is this run's when its
 * brief names the run's plan folder, or when the agent that spawned it is. The run's branch does not place one: a brief
 * of another run names it as a base. None when no builder is among them, since then the transcripts hold only part of the run.
 */
function agentsOf(slug, { repo, projectsRoot }) {
  const { agents } = readRun(repo, slug, { needles: [`/${slug}/`], projectsRoot });
  const byId = new Map(agents.map((agent) => [agent.id, agent]));
  const isOurs = (agent, seen = new Set()) => agent !== undefined && !seen.has(agent.id) &&
    (agent.matched.length > 0 || isOurs(byId.get(agent.parentId), seen.add(agent.id)));
  const ours = agents.filter((agent) => agent.id !== 'pilot' && isOurs(agent));
  return ours.some(isBuilder) ? ours : [];
}

/** A run's figures, each null when nothing recorded it, and its agents. */
function figuresOf({ slug, record, commits, stored = false }, sources) {
  const agents = agentsOf(slug, sources);
  return {
    size: commits?.lines || null,
    working: sum(agents.map((agent) => agent.durationMs)) || null,
    gates: gateSpans([record])[0] ?? null,
    output: sum(agents.flatMap((agent) => Object.values(agent.models)).map((tokens) => tokens.output)) || null,
    faults: faultsOf(record, commits?.trailers ?? [], stored),
    agents,
  };
}

const median = (values) => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
};

const NOT_RECORDED = 'not recorded';
const said = (value, words) => (value === null ? NOT_RECORDED : words(value));
const faultsTotal = ({ faults: { reviews, partial, after } }) => (reviews === null || partial || after === null ? null : reviews + after);

/** Both halves of a run's faults, or what it recorded of them, never that as if it were all. */
function faultWords(figures) {
  const { reviews, partial, after } = figures.faults;
  const total = faultsTotal(figures);
  if (total !== null) return `${total} (${reviews} in reviews, ${after} after)`;
  if (reviews === null && after === null) return NOT_RECORDED;
  const inReviews = reviews === null ? `in reviews ${NOT_RECORDED}` : `${reviews} in reviews${partial ? `, others ${NOT_RECORDED}` : ''}`;
  return `${inReviews}, ${after === null ? `after them ${NOT_RECORDED}` : `${after} after`}`;
}

/** Each figure's name, its value in `figuresOf`'s answer, how a value reads, and how this run's own does when that says more. */
const FIGURES = [
  ['Size, changed lines', (f) => f.size, count],
  ['Time, agents working', (f) => f.working, hours],
  ['Time, Gate 1 to Gate 2', (f) => f.gates, hours],
  ['Usage, output tokens', (f) => f.output, count],
  ['Faults fixed', faultsTotal, count, faultWords],
];

const row = (cells) => `| ${cells.join(' | ')} |`;

/** The figures' table: this run, and with past features their median and how many of them recorded it. */
function tableOf(mine, past) {
  const beside = (...cells) => (past.length ? cells : []);
  return [
    row(['Figure', 'This run', ...beside('Median of past', 'Recorded by')]),
    row(['---', '---:', ...beside('---:', '---:')]),
    ...FIGURES.map(([name, valueOf, words, own = (f) => said(valueOf(f), words)]) => {
      const values = past.map(valueOf).filter((value) => value !== null);
      return row([name, own(mine), ...beside(said(median(values), words), `${values.length} of ${past.length}`)]);
    }),
  ];
}

/** The size §8 of a run's plan expects, which only a layer-built feature states; null without one. */
function plannedSize(dir) {
  const plan = path.join(dir, 'architecture.md');
  if (!fs.existsSync(plan)) return null;
  const [, eighth = ''] = fs.readFileSync(plan, 'utf8').split(/^## 8\b.*$/m);
  return expectedSize(eighth.split(/^## /m)[0]);
}

/** The largest context a call of these agents held, from the calls log; null when it holds none of them. */
function largestContext(ids, callsDir) {
  let largest = null;
  for (const name of ids.size && fs.existsSync(callsDir) ? fs.readdirSync(callsDir).filter((file) => CALLS_FILE.test(file)) : []) {
    for (const line of fs.readFileSync(path.join(callsDir, name), 'utf8').split('\n')) {
      if (!ids.has(/"agentId":"([\w-]+)"/.exec(line)?.[1])) continue;
      try {
        const { context } = JSON.parse(line);
        if (context > largest) largest = context;
      } catch {
        // a line cut short as it was written
      }
    }
  }
  return largest;
}

/** What would correct the plan rule's guess of how much one agent can build (A4). */
function guessLines(run, mine, planned, callsDir) {
  const builders = new Set(mine.agents.filter(isBuilder).map((agent) => agent.id));
  const builds = Array.isArray(run.record.agents) ? run.record.agents : [];
  const parts = (Array.isArray(run.record.slices) ? run.record.slices : []).map((slice) => identifierOf(slice?.slice)).filter(Boolean)
    .map((part) => `${part} ${said(builds.filter((one) => one?.slice === part).length || null, count)}`);
  return [
    'To correct the guess of 800 changed lines for one agent:',
    '',
    `- Expected lines: ${said(planned?.lines ?? null, count)}`,
    `- Changed lines: ${said(mine.size, count)}`,
    `- Builder's largest context: ${said(largestContext(builders, callsDir), (tokens) => `${count(tokens)} tokens`)}`,
    `- Agents per part: ${builds.length && parts.length ? parts.join(', ') : NOT_RECORDED}`,
  ];
}

/** Which of the first layer-built features this is, and at the last of them the question they were counted for. */
function layerLines(nth) {
  if (nth > LAYERS_COUNTED) return [];
  const ask = nth === LAYERS_COUNTED ? ' Ask the user whether slices go, on these reports.' : '';
  return ['', `This is layer-built feature ${nth} of ${LAYERS_COUNTED}.${ask}`];
}

/** How many past features are of similar size, and the ones read, by name so the user can judge how alike they were. */
function similarLine(size, similar, read) {
  const range = size === null ? "this run's changed lines are not recorded" : `${count(Math.ceil(size / 2))} to ${count(size * 2)} changed lines`;
  const newest = similar.length > read.length ? `, compared with the ${read.length} newest` : '';
  const names = read.length ? `: ${read.map((one) => `${one.slug} (${count(one.commits.lines)})`).join(', ')}` : '';
  return `${similar.length} past feature${similar.length === 1 ? '' : 's'} of similar size (${range})${newest}${names}.`;
}

/** Run `slug` beside the past features of similar size, half to double its changed lines, that `sources` hold; throws without its record. */
export function compareRun(slug, sources) {
  const records = recordsOf(sources.cwd);
  const run = records.get(slug);
  if (!run) throw new Error(`no readable run record for "${slug}" in ${path.join(sources.cwd, 'docs', 'design')} or the run store`);
  const commits = commitsOf(sources.cwd, refsOf(sources.cwd, run.record));
  const ended = commits.get(slug)?.last || Infinity;
  const past = [...records.values()].map((one) => ({ ...one, commits: commits.get(one.slug) }))
    .filter((one) => one.slug !== slug && one.commits?.lines > 0 && one.commits.last < ended)
    .sort((a, b) => b.commits.last - a.commits.last);
  const mine = figuresOf({ ...run, commits: commits.get(slug) }, sources);
  const similar = past.filter(({ commits: { lines } }) => mine.size !== null && lines >= mine.size / 2 && lines <= mine.size * 2);
  const read = similar.slice(0, MOST_PAST);
  const planned = plannedSize(run.dir);
  return [
    `### ${slug} beside past features`,
    '',
    similarLine(mine.size, similar, read),
    '',
    ...tableOf(mine, read.map((one) => figuresOf(one, sources))),
    '',
    ...guessLines(run, mine, planned, sources.callsDir ?? callLogDir()),
    ...(planned ? layerLines(1 + past.filter((one) => plannedSize(one.dir)).length) : []),
    '',
  ].join('\n');
}
