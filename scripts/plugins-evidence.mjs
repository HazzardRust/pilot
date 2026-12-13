/**
 * Plugin evidence (leaner-runs spec 3; L3, A11): whether this repository used a plugin, how many projects
 * used it, and whether planned work needs it. It only reads.
 *
 * Use comes from session transcripts under `~/.claude/projects`, which hold secrets: a transcript line
 * yields a plugin name and nothing else, taken from a `tool_use` block's `name` (`mcp__plugin_<name>_*`) or
 * a `Skill` call's `input.skill` (`<name>:<skill>`), and a name that is not `[A-Za-z0-9.-]+` is dropped.
 * Transcripts are streamed in chunks, never loaded whole; a line over 16 MB, a non-regular file and a
 * folder resolving outside the projects root are skipped.
 */

import fs from 'node:fs';
import path from 'node:path';

const PLUGIN = /^[A-Za-z0-9.-]{1,100}$/;
const MCP = /^mcp__plugin_([^_]+)_/;
const CHUNK = 1024 * 1024;
/** A line still open past this many held bytes (so about this long, plus up to one chunk) is skipped unparsed: a planted huge line cannot exhaust memory. */
const MAX_LINE_BYTES = 16 * 1024 * 1024;
/** A JSON file larger than this is read as empty: a planted huge file cannot exhaust memory. */
export const MAX_JSON_BYTES = 16 * 1024 * 1024;

/** The path's stat after links, or null where it is missing or unreadable for any reason. */
export const statOf = (file) => {
  try {
    return fs.statSync(file, { throwIfNoEntry: false }) ?? null;
  } catch {
    return null;
  }
};

/** Directory entries, or none where it is missing or unreadable. */
export const entries = (dir) => {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
};

/** The real path after links, or null where it cannot be resolved. */
export const realOf = (file) => {
  try {
    return fs.realpathSync(file);
  } catch {
    return null;
  }
};

export const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * The folder name Claude Code keys a project's transcripts by: every non-alphanumeric character a dash,
 * compared in lower case (deck/transcripts.mjs `projectDir`'s rule), since a drive letter's case varies.
 */
const projectKey = (repo) => path.resolve(repo).replace(/[^A-Za-z0-9]/g, '-').toLowerCase();

/**
 * The main checkout of a linked worktree, the parent of its common git folder (`git rev-parse
 * --git-common-dir`), read from the `.git` file and the admin folder's `commondir` without starting git;
 * `repo` itself for a main checkout or anything unreadable.
 */
const mainCheckout = (repo) => {
  // Both files are the repository's to plant: only small regular files are read (a FIFO hangs a read).
  const small = (file) => {
    const stat = statOf(file);
    return stat?.isFile() === true && stat.size <= 4096;
  };
  const dotGit = path.join(repo, '.git');
  if (!small(dotGit)) return repo;
  try {
    const gitdir = /^gitdir: (.+)$/m.exec(fs.readFileSync(dotGit, 'utf8'));
    if (!gitdir) return repo;
    const admin = path.resolve(repo, gitdir[1].trim());
    const commondir = path.join(admin, 'commondir');
    if (!small(commondir)) return repo;
    const common = path.resolve(admin, fs.readFileSync(commondir, 'utf8').trim());
    // Git's own layout only, `<common>/worktrees/<name>`, so a planted pair cannot name any `.git` it likes.
    const genuine = path.basename(common) === '.git' && path.basename(path.dirname(admin)) === 'worktrees' && realOf(path.dirname(path.dirname(admin))) === realOf(common);
    return genuine ? path.dirname(common) : repo;
  } catch {
    return repo;
  }
};

/**
 * Text a line naming a plugin holds, as Claude Code writes a tool_use block's name (compact JSON); most
 * lines hold neither, transcript text that only mentions a tool among them, and are never decoded.
 */
const MARKERS = [Buffer.from('"name":"mcp__plugin_'), Buffer.from('"name":"Skill"')];

/**
 * Calls `onLine` once for each line in `data[from, to)` holding a marker, in order. Each line is bounded
 * once, so a long line packed with markers costs one pass, not one per marker.
 */
const markedLines = (data, from, to, onLine) => {
  const hits = [];
  for (const marker of MARKERS) {
    for (let at = data.indexOf(marker, from); at !== -1 && at < to; at = data.indexOf(marker, at + marker.length)) hits.push(at);
  }
  let lineEnd = from;
  for (const at of hits.sort((a, b) => a - b)) {
    if (at < lineEnd) continue;
    const start = Math.max(from, data.lastIndexOf(10, at) + 1);
    const end = data.indexOf(10, at);
    lineEnd = end === -1 || end > to ? to : end;
    onLine(data.subarray(start, lineEnd));
  }
};

/**
 * Calls `onLine` with each line of a regular file that holds a marker, as a Buffer valid only during the
 * call. Read in chunks, never whole; a line over the cap is skipped.
 */
const eachLine = (file, onLine) => {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
  } catch {
    return;
  }
  try {
    const chunk = Buffer.alloc(CHUNK);
    let pending = Buffer.alloc(0);
    let skipping = false;
    for (;;) {
      const read = fs.readSync(fd, chunk, 0, CHUNK, null);
      if (read === 0) break;
      const data = pending.length > 0 ? Buffer.concat([pending, chunk.subarray(0, read)]) : chunk.subarray(0, read);
      let from = 0;
      if (skipping) {
        const nl = data.indexOf(10);
        if (nl === -1) continue;
        skipping = false;
        from = nl + 1;
      }
      const last = data.lastIndexOf(10);
      if (last >= from) {
        markedLines(data, from, last, onLine);
        from = last + 1;
      }
      pending = Buffer.from(data.subarray(from));
      if (pending.length > MAX_LINE_BYTES) {
        pending = Buffer.alloc(0);
        skipping = true;
      }
    }
    if (!skipping && pending.length > 0) markedLines(pending, 0, pending.length, onLine);
  } catch {
    // An unreadable transcript reads as no more use.
  } finally {
    fs.closeSync(fd);
  }
};

/** The plugin a tool_use block names, or null. */
const pluginOf = (block) => {
  if (!isObject(block) || block.type !== 'tool_use' || typeof block.name !== 'string') return null;
  const mcp = MCP.exec(block.name);
  if (mcp) return PLUGIN.test(mcp[1]) ? mcp[1] : null;
  if (block.name === 'Skill' && isObject(block.input) && typeof block.input.skill === 'string') {
    const colon = block.input.skill.indexOf(':');
    const name = colon > 0 ? block.input.skill.slice(0, colon) : '';
    return PLUGIN.test(name) ? name : null;
  }
  return null;
};

/** Adds each plugin call in one transcript at or after `since` (ms) to `counts`. */
const countFile = (file, since, counts) => {
  const stat = statOf(file);
  if (!stat?.isFile() || stat.mtimeMs < since) return;
  eachLine(file, (line) => {
    if (!line.includes('"tool_use"')) return;
    let entry;
    try {
      entry = JSON.parse(line.toString('utf8'));
    } catch {
      return;
    }
    if (!isObject(entry) || !isObject(entry.message) || !Array.isArray(entry.message.content)) return;
    const at = typeof entry.timestamp === 'string' ? Date.parse(entry.timestamp) : NaN;
    if (!(at >= since)) return;
    for (const block of entry.message.content) {
      const name = pluginOf(block);
      if (name !== null) counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  });
};

/** True when `real` (already resolved) is strictly inside the resolved folder `realParent`. */
const within = (realParent, real) => {
  if (real === null) return false;
  const rel = path.relative(realParent, real);
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
};

/**
 * Plugin calls in one project folder: its `*.jsonl` transcripts and each session's `subagents/*.jsonl`,
 * each resolving, links followed, inside the folder.
 */
const countDir = (dir, since) => {
  const counts = new Map();
  const realDir = realOf(dir);
  if (realDir === null) return counts;
  const count = (file) => {
    if (within(realDir, realOf(file))) countFile(file, since, counts);
  };
  for (const entry of entries(dir)) {
    const full = path.join(dir, entry.name);
    if (entry.name.endsWith('.jsonl')) count(full);
    else if (entry.isDirectory()) {
      const sub = path.join(full, 'subagents');
      for (const one of entries(sub)) if (one.name.endsWith('.jsonl')) count(path.join(sub, one.name));
    }
  }
  return counts;
};

/** Project folders under `~/.claude/projects` that resolve inside it, each with its name. */
const projectDirs = (home) => {
  const root = path.join(home, '.claude', 'projects');
  const realRoot = realOf(root);
  if (realRoot === null) return [];
  return entries(root)
    .map((entry) => ({ name: entry.name, dir: path.join(root, entry.name) }))
    .filter(({ dir }) => {
      const real = realOf(dir);
      return within(realRoot, real) && statOf(real)?.isDirectory() === true;
    });
};

const toMs = (since) => (since instanceof Date ? since.getTime() : typeof since === 'number' ? since : 0);

/** True for a folder keyed `key` or one of its `<key>-*` worktrees', in any case. */
const isHere = (name, key) => {
  const lower = name.toLowerCase();
  return lower === key || lower.startsWith(`${key}-`);
};

/**
 * Plugin use at or after `since`, from one scan of `~/.claude/projects` (transcripts run to gigabytes). Names
 * only. Here is this repository's folder, its main checkout's when `repo` is a linked worktree, and their
 * `<key>-*` worktrees': `used` counts calls here; `everywhere` counts the projects that called each plugin,
 * here as one; `elsewhere` names the folders outside here.
 * @param {{ home: string, repo: string, since?: number | Date }} where
 * @returns {{ used: Map<string, number>, everywhere: Map<string, number>, elsewhere: Map<string, string[]> }}
 */
export function evidence({ home, repo, since }) {
  const ms = toMs(since);
  const keys = [projectKey(repo), projectKey(mainCheckout(repo))];
  const used = new Map();
  const everywhere = new Map();
  const elsewhere = new Map();
  const add = (map, name, value) => map.set(name, map.has(name) ? map.get(name) + value : value);
  for (const { name: folder, dir } of projectDirs(home)) {
    const here = keys.some((key) => isHere(folder, key));
    for (const [name, n] of countDir(dir, ms)) {
      if (!here || !used.has(name)) add(everywhere, name, 1);
      if (here) add(used, name, n);
      else if (/^[A-Za-z0-9-]+$/.test(folder)) elsewhere.set(name, [...(elsewhere.get(name) ?? []), folder]);
    }
  }
  return { used, everywhere, elsewhere };
}

/** Signals that planned work needs a plugin: dependency names (exact or a scope) and root files. */
const SIGNALS = [
  { plugin: 'supabase', deps: (dep) => dep === 'supabase' || dep.startsWith('@supabase/'), files: ['supabase/config.toml'] },
  { plugin: 'stripe', deps: (dep) => dep === 'stripe' || dep.startsWith('@stripe/'), files: [] },
  { plugin: 'vercel', deps: (dep) => dep === 'vercel' || dep.startsWith('@vercel/'), files: ['vercel.json'] },
];

const dependencies = (repo) => {
  const file = path.join(repo, 'package.json');
  const stat = statOf(file);
  if (!stat?.isFile() || stat.size > MAX_JSON_BYTES) return [];
  let pkg;
  try {
    pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return [];
  }
  if (!isObject(pkg)) return [];
  return ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']
    .flatMap((field) => (isObject(pkg[field]) ? Object.keys(pkg[field]) : []))
    .filter((dep) => /^[@\w./-]{1,214}$/.test(dep));
};

/** A plugin name as a whole word: `stripe` in "Stripe Checkout", not in `stripe-ansi`. */
const mentions = (text, plugin) => new RegExp(`(?<![\\w-])${plugin}(?![\\w-])`, 'i').test(text);

/**
 * Plugins planned work needs, each with why: a dependency, a root file, or an open ticket or signed plan
 * naming it. `texts` are those bodies, passed in by the caller as `{ id, text }`.
 * @param {{ repo: string, texts?: Array<{ id: string, text: string }> }} where
 * @returns {Map<string, string>}
 */
export function plannedHere({ repo, texts = [] }) {
  const planned = new Map();
  const deps = dependencies(repo);
  for (const { plugin, deps: matches, files } of SIGNALS) {
    const dep = deps.find(matches);
    const file = files.find((one) => statOf(path.join(repo, one))?.isFile());
    const ticket = texts.find((one) => isObject(one) && typeof one.text === 'string' && typeof one.id === 'string' && /^[\w-]{1,64}$/.test(one.id) && mentions(one.text, plugin));
    const why = dep ? `dependency ${dep}` : file ? `root ${file}` : ticket ? `ticket ${ticket.id}` : null;
    if (why !== null) planned.set(plugin, why);
  }
  return planned;
}
