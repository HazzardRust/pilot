/**
 * The release PR: the one open PR `pilot → main`, labelled `release`, which the user merges
 * (pilot-develop-line spec 1; L3, L4, A4; one-integration-line A1, A6). Every landing rewrites
 * its title and body whole from git: one row per first-parent `Merge feat/<slug> into pilot` in
 * main..pilot, oldest first. Rows carry the feature, its PR and the landing sha, never a ticket
 * or a closing report, which live on the local deck (A4). Every `gh` call is argv, never a shell
 * string.
 */

import fs from 'node:fs';
import path from 'node:path';

import { storeDir } from '../deck/store-dir.mjs';
import { firstLine, landingSubjects, LEGACY_PILOT, pilotBranch, remoteDefaultBranch } from './pilot-branch.mjs';
import { git as storeGit, planHome } from './plan-home.mjs';
import { overviewOf, publicGap, quiet, whatChangesOf } from './pr-overview.mjs';
import { runRef, runRemote } from './remotes.mjs';

const LABEL = 'release';
const TITLE_MAX = 120;
/** A merge of a feature, a slug of ref-safe characters only, so no row breaks the table; a landing when `landingSubjects` names it. */
const FEATURE_MERGE = /^Merge (feat\/([A-Za-z0-9._/-]+)) into \S+$/;

/** `Release: a, b, c +N more`, as many slugs as fit in `TITLE_MAX` characters. */
function titleOf(slugs) {
  const names = [...new Set(slugs)];
  if (!names.length) return 'Release';
  for (let n = names.length; ; n--) {
    const more = names.length - n;
    const title = `Release:${n ? ` ${names.slice(0, n).join(', ')}` : ''}${more ? ` +${more} more` : ''}`;
    if (title.length <= TITLE_MAX || n === 0) return title;
  }
}

/**
 * The release PR's title, body and rows from git (L3). `git` is `(args) => string`; `pilotRef`
 * and `mainRef` are refs git takes literally, `pilotRef` the ref of the pilot branch `name`; a row is
 * each merge `landingSubjects` names, onto that branch or the legacy pilot (L8).
 * `prs` is the host's merged **Review**s into pilot
 * (the newest 200; an older one reads `–`), the feature PR of each row, never a fork's, the
 * highest number when several. Above the table, `## Overview` with one line per row (pr-overview
 * A5), left out when no landed feature's artefact has a What changes sentence.
 */
export function releaseNotes({ git, name, pilotRef, mainRef, prs }) {
  const log = git(['log', '--first-parent', '--reverse', '--format=%H%x09%P%x09%s', `${mainRef}..${pilotRef}`]);
  const rows = [];
  for (const line of String(log).split(/\r?\n/)) {
    const [sha, parents, ...rest] = line.split('\t');
    const subject = rest.join('\t');
    const [, head, slug] = FEATURE_MERGE.exec(subject) ?? [];
    if (!slug || !landingSubjects(head, name).includes(subject) || parents.split(' ').length !== 2) continue;
    const numbers = prs.filter((pr) => pr?.head === `feat/${slug}` && pr.crossRepo !== true && Number.isSafeInteger(pr.number) && pr.number > 0).map((pr) => pr.number);
    rows.push({ slug, pr: numbers.length ? Math.max(...numbers) : null, sha });
  }
  const table = ['| Feature | PR | Landing |', '| --- | --- | --- |', ...rows.map(({ slug, pr, sha }) => `| ${slug} | ${pr === null ? '–' : `#${pr}`} | ${sha} |`)];
  if (!rows.length) return { title: titleOf([]), body: `No feature landed on ${name} since main.`, rows };
  const title = titleOf(rows.map((row) => row.slug));
  const sentences = rows.map(({ slug }) => {
    const sentence = whatChanges(git, pilotRef, slug);
    return sentence === null ? null : quiet(sentence);
  });
  const overview = ['## Overview', '', ...rows.map(({ slug }, at) => (sentences[at] ? `- ${slug}: ${sentences[at]}` : `- ${slug}`))];
  return { title, body: `${overview.join('\n')}\n\n${table.join('\n')}`, rows };
}

/**
 * The first sentence of the What changes line in the overview of `slug`'s artefact, at `pilotRef` or, when the
 * branch holds none, as last saved in its run folder (pr-overview A5; private-run-files spec 11); null when git
 * cannot show the artefact, it has no such line, or a run folder's sentence is not for other people.
 */
function whatChanges(git, pilotRef, slug) {
  const file = `docs/design/${slug}/architecture.md`;
  try {
    // ls-tree answers empty for a missing path where show would print `fatal:` into the landing's output.
    if (String(git(['ls-tree', '--name-only', pilotRef, '--', file])).trim()) return firstChange(git(['show', `${pilotRef}:${file}`]));
    const sentence = firstChange(savedArtefact(git, slug));
    return sentence === null || publicGap(sentence) !== null ? null : sentence;
  } catch {
    return null;
  }
}

/** The first sentence of the What changes line in `markdown`'s overview, or null. */
function firstChange(markdown) {
  const what = whatChangesOf(overviewOf(markdown) ?? '');
  return what ? /^.*?[.!?](?=\s|$)|^.*$/.exec(what)[0] : null;
}

/** `slug`'s artefact as last saved in the run store: a landed run's ticket, and so its signed version, may be gone. Throws when there is none. */
function savedArtefact(git, slug) {
  // Asked first, so a repository that never held a private run is given no key for one.
  if (!fs.existsSync(path.join(storeDir(), 'plans'))) throw new Error('no run store');
  const repo = String(git(['rev-parse', '--path-format=absolute', '--git-common-dir'])).trim();
  const { dir } = planHome({ repo, slug, artefact: `plans/${slug}/architecture.md` });
  return storeGit(path.dirname(dir), ['cat-file', 'blob', `HEAD:${slug}/architecture.md`]);
}

/**
 * Main gets pilot through the release PR (A1, A6): the open one from this repository's pilot to
 * the default branch, rewritten with `releaseNotes` and labelled, else one opened ready with them
 * and the label; a label the host cannot make costs the label, never the PR (the adapter drops it).
 * Answers `{ number, opened }`; under a run remote other than origin, or with no host (`none`),
 * `{ number: null, byHand }`, the pilot to open one from, with no host call; when git or the host
 * cannot answer, `{ number: null, why }`. `already`, the feature on pilot before this landing,
 * rewrites an open one but opens none: with none, `{ number: null, none: true }`. Never merges and
 * never throws: the feature is already landed.
 * `name` is the pilot branch, `pilotBranch`'s when none is passed.
 * @param {{ git: (args: string[]) => string, host: import('../deck/host.mjs').Host | null, name?: string, already?: boolean }} options
 */
export function releasePr({ git, host, name, already = false }) {
  const unknown = (why) => ({ number: null, opened: false, why });
  let runs;
  let base;
  try {
    name ??= pilotBranch(git);
    runs = runRemote(git);
    if (runs === 'origin' && host !== null) base = remoteDefaultBranch(git);
  } catch (err) {
    return unknown(firstLine(err));
  }
  if (host === null || runs !== 'origin') return { number: null, opened: false, byHand: runs === null || runs === 'origin' ? name : `${runs}/${name}` };
  let open;
  try {
    // A fork's branch of that name is never the release PR.
    open = host.reviews({ head: name, base, state: 'open' })
      .find((pr) => pr.head === name && pr.base === base && pr.crossRepo === false && Number.isSafeInteger(pr.number) && pr.number > 0);
  } catch (err) {
    return unknown(`${host.cli} pr list failed: ${firstLine(err)}`);
  }
  if (!open && already) return { number: null, opened: false, none: true };
  let notes;
  try {
    // A landing from before the move (L8) has its PR merged into the legacy pilot.
    const merged = (into) => host.reviews({ base: into, state: 'merged', limit: 200 });
    const features = name === LEGACY_PILOT ? merged(name) : [...merged(name), ...merged(LEGACY_PILOT)];
    notes = releaseNotes({ git, name, pilotRef: runRef(runs, name), mainRef: runRef(runs, base), prs: features });
  } catch (err) {
    return unknown(`release notes failed: ${firstLine(err)}`);
  }
  const { title, body } = notes;
  const verb = open ? 'edit' : 'create';
  try {
    if (open) {
      const { why } = host.edit(open.number, { title, body, label: LABEL });
      return { number: open.number, opened: false, ...(why === undefined ? {} : { labelWhy: why }) };
    }
    const { number, why } = host.open({ base, head: name, title, body, label: LABEL });
    return { number, opened: true, ...(why === undefined ? {} : { labelWhy: why }) };
  } catch (err) {
    return unknown(`${host.cli} pr ${verb} failed: ${firstLine(err)}`);
  }
}
