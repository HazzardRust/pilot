/**
 * What a tab reads (status-line-tabs L8, A2, A9): its repository's name, plus only what a clash needs. A list is
 * named at once, because whether a name is enough depends on the others in it.
 */
import { repoKey, repoOf } from './runs.mjs';

/** Each folder's repository, read off the disk once found: a page names every tab several times over. A miss is asked again, since a worktree can be made after its folder is named. */
const repositories = new Map();

function repositoryOf(dir) {
  const known = repositories.get(dir) ?? repoOf(dir);
  if (known !== null) repositories.set(dir, known);
  return known;
}

const partsOf = (dir) => (dir.replace(/[\\/]+$/, '') || dir).split(/[\\/]/);

/** Each path's shortest tail that no other path here ends in, letter case aside, since the strips draw capitals. */
function shortestTails(paths) {
  const tails = paths.map((parts) => parts.map((_, n) => parts.slice(-n - 1).join('/')));
  const seen = new Map();
  for (const tail of tails.flat()) seen.set(tail.toLowerCase(), (seen.get(tail.toLowerCase()) ?? 0) + 1);
  return tails.map((own) => own.find((tail) => tail !== '' && seen.get(tail.toLowerCase()) === 1) ?? own.at(-1));
}

/** The worktrees' names within their repository, without the leading `<repo>-` unless another folder is called what is left. */
function treeNames(repo, dirs) {
  const prefix = `${partsOf(repo).at(-1)}-`.toLowerCase();
  const paths = dirs.map(partsOf);
  const folders = new Set(paths.map((parts) => parts.at(-1).toLowerCase()));
  return shortestTails(paths.map((parts) => {
    const folder = parts.at(-1);
    const short = folder.toLowerCase().startsWith(prefix) ? folder.slice(prefix.length) : '';
    return short === '' || folders.has(short.toLowerCase()) ? parts : [...parts.slice(0, -1), short];
  }));
}

/** The name of each folder in `dirs`, in its order, all distinct for distinct folders. */
export function tabNames(dirs) {
  const groups = new Map();
  for (const dir of dirs) {
    const repo = repositoryOf(dir) ?? dir;
    const key = repoKey(repo);
    const group = groups.get(key) ?? { key, repo, dirs: [] };
    groups.set(key, group);
    group.dirs.push(dir);
  }
  const names = new Map();
  const labels = shortestTails([...groups.values()].map((group) => partsOf(group.repo)));
  [...groups.values()].forEach((group, i) => {
    const trees = group.dirs.filter((dir) => repoKey(dir) !== group.key);
    const told = treeNames(group.repo, trees);
    for (const dir of group.dirs) names.set(dir, labels[i]);
    if (group.dirs.length > 1) trees.forEach((dir, n) => names.set(dir, `${labels[i]} (${told[n]})`));
  });
  // A folder may itself be called `pilot (x)`: whatever still reads the same says its whole path.
  const all = dirs.map((dir) => names.get(dir));
  return all.map((name, i) => (all.indexOf(name) === all.lastIndexOf(name) ? name : dirs[i]));
}
