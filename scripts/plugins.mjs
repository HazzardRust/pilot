/**
 * The plugin report (leaner-runs spec 1, 2; L1, L2, A8, A10): what loads in this repository, from which
 * scope, from where, at what static cost. It only reads: the user's `~/.claude/settings.json`, the
 * repository's `.claude/settings.json` (committed) and `.claude/settings.local.json` (personal), the
 * installed plugin list and the folders it names under `~/.claude/plugins`, the account-synced and built-in
 * plugin folders, and two keys of `~/.claude.json` (built-in usage ids, connector names). Every input is
 * user- or repository-controlled: an unreadable or malformed file reads as empty, a plugin id that is not
 * `<name>@<market>` is no row, and an install path outside `~/.claude/plugins` is never read.
 *
 * Cost is static (A10): skill folders holding a SKILL.md and MCP servers in `.mcp.json` or the manifest.
 * `tokens` is set only where a probe recorded them; no probe record exists yet, so no row carries it.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { isHere, plannedHere, projectKey, useByProject, usedEverywhere, usedHere } from './plugins-evidence.mjs';

/** A plugin id as Claude Code writes it, `<name>@<market>`; anything else (`__proto__`, `a/b@c`) is no row. */
const ID = /^[A-Za-z0-9._-]+@[A-Za-z0-9._-]+$/;
const NAME = /^[A-Za-z0-9._-]+$/;
/** Lowest first: a later scope's value wins per plugin (probed both ways, architecture §3). */
const SCOPES = ['user', 'project', 'local'];
const SOURCES = ['settings', 'synced', 'built-in', 'claude.ai account', 'source unknown', 'not loaded'];
const USAGE = 'usage: pilot plugins [--proposal] [--json] | --declared\n';

/** A JSON file larger than this is read as empty: a planted huge file cannot exhaust memory. */
const MAX_JSON_BYTES = 16 * 1024 * 1024;
/** Use older than this does not count as use here (spec 3). */
const USE_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

/** The path's stat after links, or null where it is missing or unreadable for any reason. */
const statOf = (file) => {
  try {
    return fs.statSync(file, { throwIfNoEntry: false }) ?? null;
  } catch {
    return null;
  }
};

const isFile = (file) => statOf(file)?.isFile() === true;
const isDir = (file) => statOf(file)?.isDirectory() === true;

/** Parsed JSON, or null where the file is missing, not a regular file (a FIFO hangs a read), too large, unreadable or malformed. */
const readJson = (file) => {
  const stat = statOf(file);
  if (!stat?.isFile() || stat.size > MAX_JSON_BYTES) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
};

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Directory entries, or none where it is missing or unreadable. */
const entries = (dir) => {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
};

/** `enabledPlugins` of a settings file as [id, boolean] pairs, well-formed ids and boolean values only. */
const enabledPlugins = (file) => {
  const settings = readJson(file);
  const enabled = isObject(settings) ? settings.enabledPlugins : null;
  if (!isObject(enabled)) return [];
  return Object.entries(enabled).filter(([id, value]) => ID.test(id) && typeof value === 'boolean');
};

/** Skill folders under `root/skills` holding a SKILL.md, plus `commands/*.md`, which Claude Code lists as skills too. */
const countSkills = (root) =>
  entries(path.join(root, 'skills')).filter((entry) => isFile(path.join(root, 'skills', entry.name, 'SKILL.md'))).length +
  entries(path.join(root, 'commands')).filter((entry) => entry.name.endsWith('.md') && isFile(path.join(root, 'commands', entry.name))).length;

/** MCP server names in `.mcp.json` (wrapped in `mcpServers` or bare) and an inline manifest `mcpServers`. */
const countMcpServers = (root) => {
  const names = new Set();
  const mcp = readJson(path.join(root, '.mcp.json'));
  if (isObject(mcp)) for (const name of Object.keys(isObject(mcp.mcpServers) ? mcp.mcpServers : mcp)) names.add(name);
  const manifest = readJson(path.join(root, '.claude-plugin', 'plugin.json'));
  if (isObject(manifest) && isObject(manifest.mcpServers)) for (const name of Object.keys(manifest.mcpServers)) names.add(name);
  return names.size;
};

const counts = (root) => (root === null ? { skills: 0, mcpServers: 0 } : { skills: countSkills(root), mcpServers: countMcpServers(root) });

/** The real path after links, or null where it cannot be resolved. */
const realOf = (file) => {
  try {
    return fs.realpathSync(file);
  } catch {
    return null;
  }
};

/** True when `child` resolves, links followed, to `parent` or a folder inside it. */
const inside = (parent, child) => {
  const [realParent, realChild] = [realOf(parent), realOf(child)];
  if (realParent === null || realChild === null) return false;
  const rel = path.relative(realParent, realChild);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
};

/** id → install folder from `installed_plugins.json`, only folders under the plugin root; a repo's own project install first. */
const installPaths = (pluginsRoot, repo) => {
  const file = readJson(path.join(pluginsRoot, 'installed_plugins.json'));
  const plugins = isObject(file) && isObject(file.plugins) ? file.plugins : {};
  const found = new Map();
  for (const [id, installs] of Object.entries(plugins)) {
    if (!ID.test(id) || !Array.isArray(installs)) continue;
    const usable = installs.filter(
      (one) => isObject(one) && typeof one.installPath === 'string' && path.isAbsolute(one.installPath) && inside(pluginsRoot, one.installPath),
    );
    const mine = usable.find((one) => typeof one.projectPath === 'string' && path.resolve(one.projectPath) === path.resolve(repo));
    const pick = mine ?? usable.find((one) => one.scope === 'user') ?? usable[0];
    if (pick) found.set(id, pick.installPath);
  }
  return found;
};

/** Account-synced plugins: `synced/<account>_<org>/<name>[~g<n>]/`, each a folder with its `.meta.json` beside it. */
const syncedRows = (pluginsRoot) => {
  const rows = [];
  for (const account of entries(path.join(pluginsRoot, 'synced'))) {
    const dir = path.join(pluginsRoot, 'synced', account.name);
    for (const entry of entries(dir)) {
      const name = entry.name.replace(/~g\d+$/, '');
      if (!NAME.test(name) || !isDir(path.join(dir, entry.name)) || !isFile(path.join(dir, `${entry.name}.meta.json`))) continue;
      rows.push({ id: `${name}@synced`, scopes: [], value: true, source: 'synced', ...counts(path.join(dir, entry.name)) });
    }
  }
  return rows;
};

/** Built-ins: `store/<name>_builtin-<hash>.json` and the `@builtin` ids Claude Code recorded in `pluginUsage`. */
const builtInIds = (pluginsRoot, claudeJson) => {
  const ids = new Set();
  for (const entry of entries(path.join(pluginsRoot, 'store'))) {
    const match = /^([A-Za-z0-9.-]+)_builtin-[0-9a-f]+\.json$/.exec(entry.name);
    if (entry.isFile() && match) ids.add(`${match[1]}@builtin`);
  }
  const usage = isObject(claudeJson) && isObject(claudeJson.pluginUsage) ? claudeJson.pluginUsage : {};
  for (const id of Object.keys(usage)) if (ID.test(id) && id.endsWith('@builtin')) ids.add(id);
  return ids;
};

/** claude.ai connectors the account has connected: names only, printable and bounded. */
const connectorNames = (claudeJson) => {
  const list = isObject(claudeJson) && Array.isArray(claudeJson.claudeAiMcpEverConnected) ? claudeJson.claudeAiMcpEverConnected : [];
  return [...new Set(list.filter((name) => typeof name === 'string' && /^[\w .@()-]{1,100}$/.test(name)))];
};

/**
 * Every plugin that would load in `repo` for the user at `home`, one row each: settings-scoped plugins with
 * their scopes and the highest scope's value, then synced, built-in and claude.ai connector rows (A8).
 * Each row carries its evidence (spec 3): calls in this repository's transcripts since `since` (`used`), the
 * project folders that called it (`everywhere`) and those outside this repository by folder name
 * (`elsewhere`), and why planned work needs it, or null (`planned`).
 * @param {{ home: string, repo: string, since?: number, texts?: Array<{ id: string, text: string }> }} where
 * @returns {Array<{ id: string, scopes: string[], value: boolean, source: string, skills: number, mcpServers: number, tokens?: number, used: number, everywhere: number, elsewhere: string[], planned: string | null }>}
 */
export function pluginReport({ home, repo, since = Date.now() - USE_WINDOW_MS, texts = [] }) {
  const pluginsRoot = path.join(home, '.claude', 'plugins');
  const files = {
    user: path.join(home, '.claude', 'settings.json'),
    project: path.join(repo, '.claude', 'settings.json'),
    local: path.join(repo, '.claude', 'settings.local.json'),
  };
  // Run in the home folder itself, its `.claude/settings.json` is the user file, never a project one too.
  const scopes = path.resolve(repo) === path.resolve(home) ? ['user'] : SCOPES;
  const declared = new Map();
  for (const scope of scopes) {
    for (const [id, value] of enabledPlugins(files[scope])) {
      const row = declared.get(id) ?? { id, scopes: [], value };
      row.scopes.push(scope);
      row.value = value;
      declared.set(id, row);
    }
  }
  const installed = installPaths(pluginsRoot, repo);
  const claudeJson = readJson(path.join(home, '.claude.json'));
  const rows = [
    ...[...declared.values()].map((row) => ({ ...row, source: 'settings', ...counts(installed.get(row.id) ?? null) })),
    ...syncedRows(pluginsRoot),
    ...[...builtInIds(pluginsRoot, claudeJson)].map((id) => ({ id, scopes: [], value: true, source: 'built-in', skills: 0, mcpServers: 0 })),
    ...connectorNames(claudeJson).map((id) => ({ id, scopes: [], value: true, source: 'claude.ai account', skills: 0, mcpServers: 1 })),
  ];
  const unique = new Map();
  for (const row of rows) if (!unique.has(row.id)) unique.set(row.id, row);
  const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  // Evidence joins onto rows by plugin name only; a used name with no row is never printed (no transcript text leaves).
  const projects = useByProject({ home, since });
  const used = usedHere({ home, repo, since, projects });
  const everywhere = usedEverywhere({ home, since, projects });
  const planned = plannedHere({ repo, texts });
  // Project folders outside this repository (and its `<key>-*` worktrees) that called each plugin: folder names only.
  const key = projectKey(repo);
  const elsewhereOf = (name) => projects.filter((p) => !isHere(p.name, key) && /^[A-Za-z0-9-]+$/.test(p.name) && p.counts.has(name)).map((p) => p.name);
  const evidence = (name) => ({ used: used.get(name) ?? 0, everywhere: everywhere.get(name) ?? 0, elsewhere: elsewhereOf(name) });
  const joined = [...unique.values()].map((row) => {
    const name = row.id.split('@')[0];
    return { ...row, ...evidence(name), planned: planned.get(name) ?? null };
  });
  // A plugin planned work needs that nothing loads is its own row: its name and why come from the repository, never a transcript.
  const loaded = new Set(joined.map((row) => row.id.split('@')[0]));
  for (const [name, why] of planned) {
    if (!loaded.has(name)) joined.push({ id: name, scopes: [], value: false, source: 'not loaded', skills: 0, mcpServers: 0, ...evidence(name), planned: why });
  }
  return joined.sort((a, b) => SOURCES.indexOf(a.source) - SOURCES.indexOf(b.source) || byId(a, b));
}

/**
 * The plugin proposal (spec 4, 5; A9): report rows turned into scoped add and drop lines, each with the
 * settings file its Yes writes and the `claude plugin` argv that writes it (L11: Claude Code owns the
 * format). A plugin used in 2 or more projects stays at user scope, with a project drop where this repository
 * neither uses nor plans it; any other enabled user-scope plugin is a
 * user drop, plus a project add where this repository uses or plans it; an unused local or project
 * declaration is a drop at its own scope. User-scope lines are for the user to run: the pilot runs none.
 * Only settings-sourced rows with a `<name>@<market>` id give lines, so every argv word is fixed or that id.
 * @param {ReturnType<typeof pluginReport>} rows
 * @param {{ home: string, repo: string }} where
 */
export function proposal(rows, { home, repo }) {
  const files = { user: path.join(home, '.claude', 'settings.json'), project: path.join(repo, '.claude', 'settings.json'), local: path.join(repo, '.claude', 'settings.local.json') };
  const line = (row, verb, scope, why) => ({
    id: row.id,
    scope,
    why,
    cost: `${row.skills} skills, ${row.mcpServers} MCP${row.tokens === undefined ? '' : `, ${row.tokens} tokens`}`,
    file: files[scope],
    argv: ['claude', 'plugin', verb, row.id, '--scope', scope],
  });
  const adds = [];
  const drops = [];
  // The pilot never writes the user file (A9): not from the home folder, whose project file it is, and not
  // through a committed link or a linked `.claude` folder, which a cloned repository can carry.
  const realRepo = realOf(repo) ?? path.resolve(repo);
  const atHome = realRepo === (realOf(home) ?? path.resolve(home));
  const plainFile = (file) => {
    try {
      return fs.lstatSync(file).isFile();
    } catch (error) {
      return error.code === 'ENOENT';
    }
  };
  const ownDir = (realOf(path.join(repo, '.claude')) ?? path.join(realRepo, '.claude')) === path.join(realRepo, '.claude');
  const writable = (scope) => scope === 'user' || (!atHome && ownDir && plainFile(files[scope]));
  for (const row of rows) {
    // A leading letter or digit keeps an id from reading as an option to `claude plugin`.
    if (row.source !== 'settings' || !ID.test(row.id) || !/^[A-Za-z0-9]/.test(row.id) || row.scopes.length === 0) continue;
    const top = row.scopes.at(-1);
    const wanted = row.used > 0 || row.planned !== null;
    const why = row.used > 0 ? `${row.used} calls here` : row.planned !== null ? `planned: ${row.planned}` : null;
    // Where this repository's add cannot be written, its user drop would leave a used plugin nowhere.
    if (wanted && top === 'user' && !writable('project')) continue;
    if (top !== 'user') {
      if (row.value && !wanted) drops.push(line(row, 'disable', top, 'no use here in 30 days and no plan'));
      continue;
    }
    if (row.everywhere >= 2) {
      if (row.value && !wanted) drops.push(line(row, 'disable', 'project', `no use here; stays at user scope for ${row.everywhere} other projects`));
      continue;
    }
    if (row.value) {
      const reason = why !== null ? `${why}; declare it at project scope here` : row.elsewhere.length > 0 ? `used only in ${row.elsewhere[0]}; declare it there` : 'no use in 30 days and no plan';
      drops.push(line(row, 'disable', 'user', reason));
    }
    if (why !== null) adds.push(line(row, 'enable', 'project', why));
  }
  const allowed = (l) => writable(l.scope);
  return { adds: adds.filter(allowed), drops: drops.filter(allowed) };
}

/** True when the committed `.claude/settings.json` holds an `enabledPlugins` object, even `{}` (A12); a local-only list is not one. */
export function hasDeclaration({ repo }) {
  const settings = readJson(path.join(repo, '.claude', 'settings.json'));
  return isObject(settings) && isObject(settings.enabledPlugins);
}

const proposalText = ({ adds, drops }) => {
  const show = (l) => `${l.argv[2] === 'enable' ? 'add ' : 'drop'}  ${l.scope.padEnd(7)}  ${l.id}  (${l.cost}): ${l.why}\n      ${l.argv.join(' ')}   # writes ${l.file}\n`;
  const repoLines = [...adds, ...drops].filter((l) => l.scope !== 'user');
  const userLines = drops.filter((l) => l.scope === 'user');
  if (repoLines.length + userLines.length === 0) return 'No changes proposed.\n';
  return [
    repoLines.length > 0 ? `On Yes, the pilot runs:\n${repoLines.map(show).join('')}` : '',
    userLines.length > 0 ? `Run these yourself at a terminal (user scope; the pilot runs none):\n${userLines.map(show).join('')}` : '',
  ].filter(Boolean).join('\n');
};

/** The repository root holding `cwd`: the nearest folder with a `.git` entry, else `cwd` itself. */
const repoRoot = (cwd) => {
  for (let dir = path.resolve(cwd); ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, '.git'))) return dir;
    if (path.dirname(dir) === dir) return path.resolve(cwd);
  }
};

const table = (rows) => {
  const header = ['plugin', 'on', 'scopes', 'source', 'skills', 'mcp', 'used', 'everywhere', 'planned'];
  const lines = rows.map((row) => [
    row.id,
    row.value ? 'on' : 'off',
    row.scopes.join(',') || '-',
    row.source,
    String(row.skills),
    String(row.mcpServers),
    String(row.used),
    String(row.everywhere),
    row.planned ?? '-',
  ]);
  const widths = header.map((h, i) => Math.max(h.length, ...lines.map((line) => line[i].length)));
  return [header, ...lines].map((line) => line.map((cell, i) => cell.padEnd(widths[i])).join('  ').trimEnd()).join('\n') + '\n';
};

/**
 * `pilot plugins [--proposal] [--json]` prints the report, or the proposal, for the repository holding
 * `cwd`; `pilot plugins --declared` exits 0 when it has a committed list and 1 when not, reading one file.
 * Writes nothing.
 * @returns {number} 0, 1 for `--declared` with no list, or 2 on a usage error
 */
export function main(argv, { out, err, home = os.homedir(), cwd = process.cwd() }) {
  if (argv.length === 1 && (argv[0] === '--help' || argv[0] === '-h')) {
    out(USAGE);
    return 0;
  }
  const repo = repoRoot(cwd);
  if (argv.length === 1 && argv[0] === '--declared') return hasDeclaration({ repo }) ? 0 : 1;
  const flags = new Set(argv);
  if (flags.size !== argv.length || argv.some((arg) => arg !== '--json' && arg !== '--proposal')) {
    err(USAGE);
    return 2;
  }
  const rows = pluginReport({ home, repo });
  const result = flags.has('--proposal') ? proposal(rows, { home, repo }) : rows;
  out(flags.has('--json') ? `${JSON.stringify(result, null, 2)}\n` : flags.has('--proposal') ? proposalText(result) : table(rows));
  return 0;
}
