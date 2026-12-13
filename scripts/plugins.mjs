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

import { plannedHere, useByProject, usedEverywhere, usedHere } from './plugins-evidence.mjs';

/** A plugin id as Claude Code writes it, `<name>@<market>`; anything else (`__proto__`, `a/b@c`) is no row. */
const ID = /^[A-Za-z0-9._-]+@[A-Za-z0-9._-]+$/;
const NAME = /^[A-Za-z0-9._-]+$/;
/** Lowest first: a later scope's value wins per plugin (probed both ways, architecture §3). */
const SCOPES = ['user', 'project', 'local'];
const SOURCES = ['settings', 'synced', 'built-in', 'claude.ai account', 'source unknown', 'not loaded'];
const USAGE = 'usage: pilot plugins [--json]\n';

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
 * project folders that called it (`everywhere`), and why planned work needs it, or null (`planned`).
 * @param {{ home: string, repo: string, since?: number, texts?: Array<{ id: string, text: string }> }} where
 * @returns {Array<{ id: string, scopes: string[], value: boolean, source: string, skills: number, mcpServers: number, tokens?: number, used: number, everywhere: number, planned: string | null }>}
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
  const joined = [...unique.values()].map((row) => {
    const name = row.id.split('@')[0];
    return { ...row, used: used.get(name) ?? 0, everywhere: everywhere.get(name) ?? 0, planned: planned.get(name) ?? null };
  });
  // A plugin planned work needs that nothing loads is its own row: its name and why come from the repository, never a transcript.
  const loaded = new Set(joined.map((row) => row.id.split('@')[0]));
  for (const [name, why] of planned) {
    if (!loaded.has(name)) joined.push({ id: name, scopes: [], value: false, source: 'not loaded', skills: 0, mcpServers: 0, used: used.get(name) ?? 0, everywhere: everywhere.get(name) ?? 0, planned: why });
  }
  return joined.sort((a, b) => SOURCES.indexOf(a.source) - SOURCES.indexOf(b.source) || byId(a, b));
}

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
 * `pilot plugins [--json]`: prints the report for the repository holding `cwd`; writes nothing.
 * @returns {number} 0, or 2 on a usage error
 */
export function main(argv, { out, err, home = os.homedir(), cwd = process.cwd() }) {
  if (argv.length === 1 && (argv[0] === '--help' || argv[0] === '-h')) {
    out(USAGE);
    return 0;
  }
  const json = argv.length === 1 && argv[0] === '--json';
  if (argv.length > 0 && !json) {
    err(USAGE);
    return 2;
  }
  const rows = pluginReport({ home, repo: repoRoot(cwd) });
  out(json ? `${JSON.stringify(rows, null, 2)}\n` : table(rows));
  return 0;
}
