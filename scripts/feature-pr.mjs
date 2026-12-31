/**
 * `pilot pr --ticket <id>`: the deck's one writer of a run's feature PR (deck-writes-github spec 2;
 * L1, L2, L3, L7'). It reads the ticket's run record from the deck (`/api/record`, as `pilot ready`
 * does) and the artefact from `origin/feat/<slug>`, then makes the host match them through its
 * **Host** (`deck/host.mjs`; other-host spec 2, 3):
 *
 *   no open review for `feat/<slug>` -> one `open({ draft: true })` on `prBase` of the record's base
 *   a body or a base that differs    -> one `edit(n)` carrying only what differs
 *   both the same                    -> nothing
 *
 * With `record.qaComment` set it then upserts QA's one comment, the one of this account's starting with
 * `QA_MARKER` (spec 3), through `upsertComment`: posted once, edited when the text differs.
 *
 * The body is the artefact's §2, the record's slice table and the brief's PR footer. A run whose plan is private
 * publishes less (private-run-files A1): the signed plan's overview, a built count and the footer, and of QA's comment
 * only the note it opens with. Every @mention in it is written so GitHub notifies nobody (`quiet`). The PR is found
 * by its head every time; its number is never stored (L3). The one local write is the fetch that refreshes
 * `refs/remotes/origin/feat/<slug>`, the ref an old-style run's artefact is read from. `pilot.host` at `none`, a run
 * remote other than origin, or a `feat/<slug>` origin does not have yet, prints one line and exits 0.
 * Any failure is one line naming the step, exit 1.
 */

import { bearer } from '../hooks/lib/deck-secret.js';
import { hostFor } from '../deck/host.mjs';
import { RUN_BASE, SLUG } from '../deck/runs.mjs';
import { deckUrl } from '../deck/tools.mjs';
import { listeningRepo } from '../deck/wait.mjs';
import { firstLine, git as gitAt, namePilotBranch } from './pilot-branch.mjs';
import { git as storeGit, isPrivate, planDir, planRef } from './plan-home.mjs';
import { builtLine, overviewBlock, overviewOf, overviewSection, publicGap, publicNote, quiet } from './pr-overview.mjs';
import { chosenPictures, keptAddresses, picturesBlock } from './pr-pictures.mjs';
import { runRemote } from './remotes.mjs';
import { prBase } from './stack.mjs';

const USAGE = 'usage: pilot pr --ticket <itm_id>';
const TICKET = /^itm_[0-9a-f]+$/;
/** How long the deck has to answer before this calls it down. */
const TIMEOUT_MS = 5000;
/** The longest feature name a title carries. */
const TITLE_MAX = 200;
/** The longest reason a line gives for pictures that were not added: the deck keeps 500 characters of a line, from its end. */
const WHY_MAX = 200;
/** How many open PRs on the head are read, so a fork's PR of the same branch name cannot hide this repository's. */
const LIST_LIMIT = 30;

/** The first line of QA's one comment on the feature PR, the only comment the deck edits (deck-writes-github spec 3). */
export const QA_MARKER = '<!-- pilot:qa -->';

/** A failure that already names its step. */
class StepError extends Error {}

/** C0 and C1 controls and the Unicode line and paragraph separators (U+2028, U+2029). */
const BREAKS = new RegExp(`[\\x00-\\x1f\\x7f-\\x9f${String.fromCharCode(0x2028, 0x2029)}]+`, 'g');
/** Every line break and control character folded to one space: text that stays on one line. */
const oneLine = (value) => String(value ?? '').replace(BREAKS, ' ').trim();

/** One table cell: a pipe escaped, line breaks folded, so a row stays one row. */
const cell = (value) => oneLine(value).replace(/\|/g, '\\|');

/**
 * The feature PR's body: `spec` (the artefact's §2) as it stands, the record's slices as a
 * `Slice | State | PR` table, one row per record row, and `footer` last when there is one.
 */
export function featureBody(spec, record, footer, overview = null) {
  const rows = (record.slices ?? []).map((row) => {
    const pr = Number.isInteger(row.pr) ? `#${row.pr}` : '';
    return `| ${cell(row.slice)} | ${cell(row.state)} | ${pr} |`;
  });
  const parts = [...(overview ? [overview.trimEnd()] : []), spec.trimEnd(), ['| Slice | State | PR |', '| --- | --- | --- |', ...rows].join('\n')];
  if (footer?.trim()) parts.push(footer.trim());
  return quiet(`${parts.join('\n\n')}\n`);
}

/**
 * A private run's PR body (private-run-files spec 11, A1): the plan's `overview`, how many of the record's slices
 * are built, the picture block `pictures`, and `footer`. It is handed no other part of the plan, so it can publish none.
 */
export function publicBody({ overview, record, footer, pictures = '' }) {
  const parts = [overview ? overviewSection(overview, record) : builtLine(record)];
  if (pictures) parts.push(pictures);
  if (footer?.trim()) parts.push(footer.trim());
  return quiet(`${parts.join('\n\n')}\n`);
}

/** The `## 2` section of `markdown`, its heading to the next `## ` outside a fence; throws when absent. */
function specOf(markdown) {
  const lines = markdown.split(/\r?\n/);
  let fenced = false;
  let start = -1;
  let end = lines.length;
  for (let at = 0; at < lines.length; at++) {
    if (/^\s*(```|~~~)/.test(lines[at])) fenced = !fenced;
    if (fenced) continue;
    if (start === -1 && /^## 2(?:[.\s]|$)/.test(lines[at])) start = at;
    else if (start !== -1 && lines[at].startsWith('## ')) {
      end = at;
      break;
    }
  }
  if (start === -1) throw new StepError('artefact: no ## 2 section');
  return lines.slice(start, end).join('\n');
}

/** The fenced block under the brief's `## PR footer`, or '' when there is none. */
function footerOf(brief) {
  const match = /^## PR footer\s*\n+```[^\n]*\n([\s\S]*?)\n```/m.exec(brief.replace(/\r\n/g, '\n'));
  return match ? match[1] : '';
}

/** `footerOf` for a private brief: '' too for a fence that meets a heading or another fence's opening before it closes, so an empty or unclosed one publishes no other section. */
function privateFooterOf(brief) {
  const match = /^## PR footer\s*\n+```[^\n]*\n((?:(?!```|#{1,6} )[^\n]*\n)*)```[ \t]*$/m.exec(brief.replace(/\r\n/g, '\n'));
  return match ? match[1] : '';
}

/** Line ends and trailing space aside, the same text: GitHub hands a body back with CRLF. */
const sameText = (a, b) => String(a ?? '').replace(/\r\n/g, '\n').trimEnd() === String(b ?? '').replace(/\r\n/g, '\n').trimEnd();

/** Runs one **Host** verb, rethrowing a failure as `<cli> <verb>: <first line>`. */
function step(host, verb, call) {
  try {
    return call();
  } catch (err) {
    throw new StepError(`${host.cli} ${verb}: ${firstLine(err)}`);
  }
}

/** Runs a git call, rethrowing a failure as `git <verb>: <first line>`. */
function gitStep(git, args) {
  try {
    return git(args);
  } catch (err) {
    throw new StepError(`git ${args[0]}: ${firstLine(err)}`);
  }
}

/**
 * Throws unless the record names a slug and, when it names one, a base `gh` and git may take as argv; `base` is null
 * for a record with none, the user's pilot branch.
 */
function checked(record) {
  if (!record || typeof record !== 'object') throw new StepError('record: none');
  if (typeof record.slug !== 'string' || !SLUG.test(record.slug)) throw new StepError(`record: slug ${JSON.stringify(record.slug)} is not a slug`);
  const base = record.base ?? null;
  if (base !== null && (typeof base !== 'string' || !RUN_BASE.test(base))) {
    throw new StepError(`record: base ${JSON.stringify(base)} is not <login>-pilot, the default branch or feat/<slug>`);
  }
  const artefact = record.artefact ?? `docs/design/${record.slug}/architecture.md`;
  if (typeof artefact !== 'string' || !/^[\w./-]+$/.test(artefact) || artefact.split('/').includes('..')) {
    throw new StepError(`record: artefact ${JSON.stringify(artefact)} is not a repository path`);
  }
  const feature = typeof record.feature === 'string' ? oneLine(record.feature).slice(0, TITLE_MAX) : '';
  return { slug: record.slug, base, artefact, feature: feature || record.slug };
}

/** An old-style run's body, its artefact and brief read at the branch's `tip`. */
function oldRunBody(git, tip, { slug, artefact, record }) {
  const markdown = gitStep(git, ['show', `${tip}:${artefact}`]);
  const spec = specOf(markdown);
  const briefPath = `docs/design/${slug}/brief.md`;
  const hasBrief = gitStep(git, ['ls-tree', '--name-only', tip, '--', briefPath]).trim() !== '';
  const footer = hasBrief ? footerOf(gitStep(git, ['show', `${tip}:${briefPath}`])) : '';
  return featureBody(spec, record, footer, overviewBlock(markdown, record));
}

/**
 * A private run's body, as a function of its picture block: the overview of the plan as it was signed, so no later edit is published unread, and the
 * brief's footer as signed with it. Throws on an overview that is not for other people (`publicGap`).
 */
function privateRunBody(git, record) {
  let overview;
  let footer;
  try {
    const { dir, sha, artefact, root } = planRef({ repo: git(['rev-parse', '--show-toplevel']).trim(), plan: record.plan });
    overview = overviewOf(storeGit(dir, ['cat-file', 'blob', `${sha}:${artefact}`]));
    const brief = `${root}/brief.md`;
    footer = storeGit(dir, ['ls-tree', '--name-only', sha, '--', brief]) ? privateFooterOf(storeGit(dir, ['cat-file', 'blob', `${sha}:${brief}`])) : '';
  } catch (err) {
    throw new StepError(`signed plan: ${firstLine(err)}`);
  }
  const gap = overview === null ? null : publicGap(overview);
  if (gap !== null) throw new StepError(`overview: not for other people: ${gap}`);
  return (pictures) => publicBody({ overview, record, footer, pictures });
}

/**
 * Makes the feature PR of `record` match it: `{ line, number?, wrote }`, `wrote` one of `created`,
 * `edited`, `unchanged`, `none`. `record.plan` is its ticket's signed plan, which a private run needs. `host` is the repository's **Host**, null at `none` (A1), and `git`
 * is `(args) => string` in the repository, argv only. Throws, naming the step, on a failure.
 */
export function syncFeaturePr({ host, git, record }) {
  const { slug, base: recorded, artefact, feature } = checked(record);
  const head = `feat/${slug}`;
  if (host === null) return { line: 'no PR: host none', wrote: 'none' };
  // The user's pilot branch (user-pilot-branch L5), derived from `host` and stored when neither the env nor the config
  // names it; a `feat/` base needs it only once its lower run has merged (no-main-cut A3), so a live chain never asks.
  const pilotName = () => {
    try {
      return namePilotBranch({ git, host }).name;
    } catch (err) {
      throw new StepError(`pilot branch: ${firstLine(err)}`);
    }
  };
  const name = recorded === null || !recorded.startsWith('feat/') ? pilotName() : null;
  const base = recorded ?? name;

  let runs;
  try {
    runs = runRemote(git);
  } catch (err) {
    throw new StepError(`run remote: ${firstLine(err)}`);
  }
  if (runs !== 'origin') return { line: `no PR: run remote ${runs ?? 'none'}`, wrote: 'none' };

  try {
    git(['ls-remote', '--exit-code', '--heads', 'origin', `refs/heads/${head}`]);
  } catch (err) {
    if (err.status === 2) return { line: `no PR yet: origin has no ${head}`, wrote: 'none' };
    throw new StepError(`git ls-remote: ${firstLine(err)}`);
  }
  gitStep(git, ['fetch', '-q', 'origin', `+refs/heads/${head}:refs/remotes/origin/${head}`]);
  const tip = `refs/remotes/origin/${head}`;
  // Either name is enough: a run is published whole only when nothing says its plan is private.
  const hidden = isPrivate(record.plan?.artefact) || isPrivate(artefact);
  if (hidden && !record.plan) return { line: 'no PR yet: the plan is not signed', wrote: 'none' };
  const oldBody = hidden ? null : oldRunBody(git, tip, { slug, artefact, record });
  const bodyWith = hidden ? privateRunBody(git, record) : () => oldBody;
  const chosen = picturesOf(git, record);

  // `head` matches a branch name from any fork: only this repository's own PR is the feature PR.
  const open = step(host, 'reviews', () => host.reviews({ head, state: 'open', limit: LIST_LIMIT })).filter((pr) => pr?.crossRepo === false);

  // The PR's base is worked out on every write, so a write never undoes a retarget (audit-f14 L6).
  let prOn;
  try {
    prOn = prBase({ host, base, name });
  } catch (err) {
    throw new StepError(`base: ${firstLine(err)}`);
  }
  // A `feat/` base whose lower run merged answers the pilot branch, named only now.
  prOn ??= pilotName();
  // A branch already in its base gets no new PR; an open one is still kept level (no-main-cut spec 4). A base that
  // will not fetch is not a landing.
  if (open.length === 0 && landedOn(git, tip, prOn)) {
    // A private run's branch starts with no commit of its own, on one of its base's; a landed one is a merge's second parent.
    const unstarted = hidden && gitStep(git, ['rev-list', '--first-parent', `refs/remotes/origin/${prOn}`]).split('\n').includes(gitStep(git, ['rev-parse', tip]).trim());
    return { line: unstarted ? 'no PR yet; it opens at the first commit' : `no PR: ${head} already on ${prOn}`, wrote: 'none' };
  }
  const named = hidden && publicGap(feature) !== null ? slug : feature;
  const { gap, ...wrote } = writePr(host, open, { base: prOn, head, bodyWith, chosen, title: quiet(`feat(${slug}): ${named}`) });
  const done = withComment(host, record, hidden, wrote);
  // Last on the line, where the deck looks for it (`deck/pr-writes.mjs`).
  return gap === undefined ? done : { ...done, line: `${done.line}; pictures not added: ${oneLine(gap).slice(0, WHY_MAX)}` };
}

/** `done` once QA's one comment is level too, its line saying what was done to it. */
function withComment(host, record, hidden, done) {
  const said = typeof record.qaComment === 'string' && record.qaComment.trim() !== '' ? record.qaComment : null;
  const qa = hidden ? publicNote(said) : said;
  if (qa === null) return said === null ? done : { ...done, line: `${done.line}; QA comment not published: it opens with no plain note` };
  // QA's one comment (spec 3; L3, A2): the host finds this account's comment carrying the marker every time.
  const comment = step(host, 'upsertComment', () => host.upsertComment(done.number, QA_MARKER, `${quiet(qa.trimEnd())}\n`));
  return comment === 'none' ? done : { ...done, line: `${done.line}; QA comment ${comment}` };
}

/** True when `tip` is an ancestor of origin's `base`; false when the base is not on origin or the branch is ahead. */
function landedOn(git, tip, base) {
  try {
    git(['fetch', '-q', 'origin', `+refs/heads/${base}:refs/remotes/origin/${base}`]);
  } catch {
    return false;
  }
  try {
    git(['merge-base', '--is-ancestor', tip, `refs/remotes/origin/${base}`]);
    return true;
  } catch (err) {
    if (err.status === 1) return false;
    throw new StepError(`git merge-base: ${firstLine(err)}`);
  }
}

/** The pictures chosen for `record`'s run. Only a run whose plan is private takes any: an old-style run's folder is committed (E13). */
function picturesOf(git, record) {
  if (!isPrivate(record.plan?.artefact)) return { pictures: [], key: '' };
  try {
    return chosenPictures(planDir({ repo: git(['rev-parse', '--show-toplevel']).trim(), artefact: record.plan.artefact }));
  } catch (err) {
    return { refused: firstLine(err) };
  }
}

/**
 * Opens the feature PR when none is `open`, or edits the open one where it differs from `base` and `bodyWith(block)`, the
 * body with the picture block of the `chosen` set. A set not on the host yet goes up in one edit; `gap` is why it did
 * not, or why it was refused, and the body then stands without a block (pr-screenshots spec 5).
 */
function writePr(host, open, { base, head, bodyWith, chosen, title }) {
  if (chosen.refused !== undefined) return { ...writeText(host, open, { base, head, body: bodyWith(''), title }), gap: chosen.refused };
  const kept = open.length === 0 ? null : keptAddresses(open[0].body, chosen);
  if (kept !== null || chosen.pictures.length === 0) {
    return writeText(host, open, { base, head, body: bodyWith(kept === null ? '' : picturesBlock(chosen, kept)), title });
  }
  const opened = open.length === 0 ? writeText(host, open, { base, head, body: bodyWith(''), title }) : null;
  const number = opened?.number ?? numberOf(host, open[0]);
  const done = opened ?? { line: `feature PR #${number} updated`, number, wrote: 'edited' };
  let gap;
  try {
    host.edit(number, { ...(opened || open[0].base === base ? {} : { base }), body: bodyWith(picturesBlock(chosen, chosen.pictures.map(({ name }) => `./${name}`))), files: chosen.pictures });
    if (keptAddresses(host.review(number).body, chosen) !== null) return done;
    gap = 'the host gave no address for every picture';
  } catch (err) {
    gap = firstLine(err);
  }
  // The edit may have been written in part, so what is there now decides what is left to write.
  const now = step(host, 'review', () => host.review(number));
  const text = writeText(host, [now], { base, head, body: bodyWith(''), title });
  return { ...(opened ?? text), gap };
}

/** The number of the PR the host answered with; throws when it has none. */
function numberOf(host, pr) {
  if (!Number.isInteger(pr?.number) || pr.number < 1) throw new StepError(`${host.cli} reviews: a PR with no number`);
  return pr.number;
}

/** Opens the feature PR when none is `open`, or edits the open one where it differs from `body` and `base`. */
function writeText(host, open, { base, head, body, title }) {
  if (open.length === 0) {
    const { number } = step(host, 'open', () => host.open({ base, head, title, body, draft: true }));
    return { line: `feature PR #${number} opened`, number, wrote: 'created' };
  }

  const pr = open[0];
  numberOf(host, pr);
  const change = {
    ...(pr.base === base ? {} : { base }),
    ...(sameText(pr.body, body) ? {} : { body }),
  };
  if (Object.keys(change).length === 0) return { line: `feature PR #${pr.number} unchanged`, number: pr.number, wrote: 'unchanged' };
  step(host, 'edit', () => host.edit(pr.number, change));
  return { line: `feature PR #${pr.number} updated`, number: pr.number, wrote: 'edited' };
}

/** The deck's record for `ticket`, read as `pilot ready` reads it, with the ticket's signed `plan`; null when the deck has none. */
const deckRecord = (cwd) => async (ticket) => {
  const query = new URLSearchParams({ repo: listeningRepo(cwd), ticket });
  const response = await fetch(`${deckUrl()}/api/record?${query}`, { headers: bearer(), signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) {
    const refusal = await response.json().catch(() => ({}));
    throw new Error(refusal.error ?? `the deck answered ${response.status}`);
  }
  const { record, ticket: { plan } = {} } = (await response.json()) ?? {};
  return record ? { ...record, plan } : null;
};

/**
 * `pilot pr --ticket <itm_id>`'s entry point from `bin/pilot.mjs`: prints one line and answers 0
 * when it wrote, skipped or had nothing to do, 1 on any failure.
 */
export async function main(argv, inject = {}) {
  const cwd = process.cwd();
  const say = inject.say ?? ((text) => process.stdout.write(text));
  if (argv.length !== 2 || argv[0] !== '--ticket' || !TICKET.test(argv[1])) {
    say(`${USAGE}\n`);
    return 1;
  }
  const git = inject.git ?? ((args) => gitAt(cwd, ...args));
  const readRecord = inject.readRecord ?? deckRecord(cwd);
  try {
    let host;
    try {
      host = 'host' in inject ? inject.host : hostFor(cwd, { git });
    } catch (err) {
      throw new StepError(`host: ${firstLine(err)}`);
    }
    let record;
    try {
      record = await readRecord(argv[1]);
    } catch (err) {
      throw new StepError(`record: ${firstLine(err)}`);
    }
    if (!record) throw new StepError(`record: ticket ${argv[1]} has none`);
    say(`${syncFeaturePr({ host, git, record }).line}\n`);
    return 0;
  } catch (err) {
    say(`${oneLine(err instanceof StepError ? err.message : `pilot pr: ${firstLine(err)}`)}\n`);
    return 1;
  }
}
