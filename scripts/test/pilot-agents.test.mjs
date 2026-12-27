/**
 * Slice 6 moves the pilot and its crew out of one machine's `~/.claude` and into the
 * plugin. The judgement text is the user's and is copied unchanged; what these tests
 * hold is everything a careless copy would break — the address of every agent, the
 * model each one runs on, the transport it asks the human through, and the paths it
 * resolves its own package by.
 *
 * Each assertion here stands for a way the crew is dead on arrival on a friend's
 * machine: an upstream address nothing answers, an `AskUserQuestion` that pops a
 * dialog nobody is watching, a plugin-root path pointing at a file this package does
 * not ship, or an `Agent(...)` list that silently forbids the reviewer a child was
 * told to spawn.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { checkReferences, pluginRootPaths } from '../check-references.mjs';
import { frontmatterOf as leadingFrontmatter } from './lib/area-file.mjs';
import { pilotProse } from './lib/pilot-prose.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** The seven crew agents, plus the pilot that spawns them. */
const CREW = [
  'pilot',
  'pilot-architect',
  'pilot-auditor',
  'pilot-explorer',
  'pilot-implementer',
  'pilot-co-pilot',
  'pilot-lander',
  'pilot-fundamentalist',
  'pilot-qa',
  'pilot-teacher',
  'pilot-problem-analyst',
  'pilot-opportunity-analyst',
];

/** Slice 8's toolbox: the children a crew agent is allowed to spawn. */
const TOOLBOX = [
  'build-error-resolver',
  'code-explorer',
  'cpp-reviewer',
  'database-reviewer',
  'docs-lookup',
  'go-reviewer',
  'pilot-evidence-runner',
  'python-reviewer',
  'react-build-resolver',
  'react-reviewer',
  'rust-reviewer',
  'security-reviewer',
  'silent-failure-hunter',
  'typescript-reviewer',
];

/**
 * The deck vocabulary the pilot holds (slices 2 to 5, and ticket-making S2). `deck_wait` left
 * it in crew-waits L5: the pilot waits through a background `pilot wait`.
 */
const DECK_TOOLS = [
  'deck_post',
  'deck_read',
  'deck_reply',
  'deck_resolve',
  'deck_status',
  'deck_ticket',
];

/**
 * Capability order, cheapest first. "Above its table default" is a claim about this
 * ordering: an agent may be dropped to a cheaper model for a mechanical slice, and
 * may never be quietly promoted past what the Models table budgeted for it.
 */
const MODEL_RANK = ['haiku', 'sonnet', 'opus', 'fable'];

/** Normalised to LF: git checks these out with CRLF on Windows, and the assertions are about content. */
const read = (rel) => (rel === 'agents/pilot.md' ? pilotProse() : fs.readFileSync(path.join(ROOT, rel), 'utf8')).replace(/\r\n/g, '\n');

const agentSource = (name) => read(`agents/${name}.md`);

const frontmatterOf = (source) => {
  const block = leadingFrontmatter(source);
  assert.ok(block, 'the file needs YAML frontmatter to be invocable');
  return block;
};

const fieldOf = (source, key) => {
  const match = new RegExp(`^${key}:[ \\t]*(.*)$`, 'm').exec(frontmatterOf(source));
  return match ? match[1].trim() : null;
};

/** The defaults the Models table in the pilot's definition budgets for each role. */
function modelDefaults() {
  const skill = pilotProse();
  const defaults = new Map();
  for (const line of skill.split('\n')) {
    // The first word of the Default cell is the default: `Opus; Sonnet on a precise slice` budgets Opus.
    const row = /^\|\s*([a-z-]+)\s*\|\s*([A-Za-z]+)[^|]*\|/.exec(line.replace(/`/g, ''));
    if (row && CREW.includes(row[1])) defaults.set(row[1], row[2].toLowerCase());
  }
  return defaults;
}

/**
 * The agent types named inside an orchestrator's `tools:` `Agent(...)` restriction, as written:
 * the pilot's by default; the co-pilot's bind its grandchildren on yellow.
 */
function spawnableTypes(name = 'pilot') {
  const tools = fieldOf(agentSource(name), 'tools');
  assert.ok(tools, `agents/${name}.md must declare a tools list`);
  const list = /Agent\(([^)]*)\)/.exec(tools);
  assert.ok(list, `agents/${name}.md must restrict Agent(...) to the types it may spawn`);
  return list[1].split(',').map((entry) => entry.trim()).filter(Boolean);
}

/**
 * The `pilot:<name>` addresses a file names as a child. `claude --agent pilot:pilot` is
 * how a human starts the pilot — a CLI flag, not an Agent-tool address — so it is not
 * a spawn and the pilot is never its own child. Nor is the `author: "pilot:<name>"` an
 * agent passes on its deck calls (author-passthrough S2): that names the agent itself.
 */
function childAddressesIn(source) {
  const spawns = source.replace(/--agent pilot:pilot/g, '').replace(/author: "pilot:[a-z0-9-]+"/g, '');
  return [...spawns.matchAll(/\bpilot:([a-z][a-z0-9-]*)\b/g)].map(([, named]) => named);
}

test('the pilot and its six crew agents ship in the plugin', () => {
  for (const name of CREW) {
    const rel = `agents/${name}.md`;
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `${rel} is missing`);
    assert.equal(fieldOf(read(rel), 'name'), name, `${rel} must be addressable as pilot:${name}`);
    assert.match(frontmatterOf(read(rel)), /^description: \S/m, `${rel} needs a description`);
  }
});

test('the pilot runs on Opus', () => {
  assert.equal(fieldOf(agentSource('pilot'), 'model'), 'opus');
});

test('no crew agent is promoted above the model its own table budgets for it', () => {
  const defaults = modelDefaults();
  assert.equal(defaults.size, CREW.length, 'the Models table must name every crew role');

  for (const name of CREW) {
    const declared = fieldOf(agentSource(name), 'model');
    assert.ok(declared, `agents/${name}.md declares no model`);
    const budget = defaults.get(name);
    assert.ok(MODEL_RANK.includes(declared), `agents/${name}.md declares unknown model ${declared}`);
    assert.ok(MODEL_RANK.includes(budget), `the Models table gives ${name} the unknown model ${budget}`);
    assert.ok(
      MODEL_RANK.indexOf(declared) <= MODEL_RANK.indexOf(budget),
      `agents/${name}.md runs ${declared}; the Models table budgets ${budget}`,
    );
  }
});

test('the pilot may spawn every agent its crew names, under the plugin-scoped address', () => {
  // Two findings, both paid for by a real run. Slice 1: a main session's Agent(...) list
  // binds every agent it spawns, so a reviewer the implementer is told to use but the
  // pilot never listed cannot be reached at all — the list is the union, not the pilot's
  // own shortlist. Slice 6: the entries must be the scoped `pilot:<name>`, because that
  // is the only address that reaches this package's copy. A bare name resolves to a
  // same-named agent in the user's own ~/.claude/agents, which shadows the plugin's, and
  // to nothing for the toolbox agents nobody has a personal copy of.
  const spawnable = spawnableTypes();

  for (const entry of spawnable) {
    assert.ok(
      entry === 'Explore' || entry.startsWith('pilot:'),
      `agents/pilot.md lists ${entry} bare; only pilot:${entry} reaches this package's own agent`,
    );
  }

  const scoped = new Set(
    spawnable.filter((entry) => entry.startsWith('pilot:')).map((entry) => entry.slice('pilot:'.length)),
  );

  for (const name of [...CREW.filter((role) => role !== 'pilot'), ...TOOLBOX]) {
    assert.ok(scoped.has(name), `agents/pilot.md cannot spawn pilot:${name}, so no crew agent can either`);
  }

  const shipped = new Set(
    fs.readdirSync(path.join(ROOT, 'agents')).map((file) => path.basename(file, '.md')),
  );
  for (const name of CREW) {
    for (const named of childAddressesIn(agentSource(name))) {
      if (!shipped.has(named)) continue;
      assert.ok(
        scoped.has(named),
        `agents/${name}.md names pilot:${named} as a child, which agents/pilot.md does not list`,
      );
    }
  }

  for (const name of scoped) {
    assert.ok(
      shipped.has(name),
      `agents/pilot.md lists pilot:${name}, which this package does not ship`,
    );
  }
});

test("the pilot's tools field grants deck_ticket", () => {
  const tools = (name) => fieldOf(agentSource(name), 'tools').split(',').map((entry) => entry.trim());
  for (const tool of DECK_TOOLS) {
    assert.ok(grantsMcp(tools('pilot'), `mcp__plugin_pilot_deck__${tool}`), `the pilot is not granted ${tool}`);
  }
  // Ticket-making A5: moving the queue is the pilot's alone. merge-first L11: the architect
  // holds deck_ticket for its one merge, which its prose limits to the `merge` action.
  for (const name of CREW.filter((agent) => agent !== 'pilot' && agent !== 'pilot-architect')) {
    assert.ok(!grantsMcp(tools(name), 'mcp__plugin_pilot_deck__deck_ticket'), `agents/${name}.md is granted deck_ticket`);
  }
});

// debugging-workflow S5 (spec 13, L2): the analyst preloads its method, and its children are
// four read-only kinds, none of which spawns.
test('the problem analyst preloads problem-analysis and spawns only its four read-only children', () => {
  const analyst = agentSource('pilot-problem-analyst');
  assert.equal(fieldOf(analyst, 'model'), 'opus');
  assert.match(fieldOf(analyst, 'skills') ?? '', /\bproblem-analysis\b/);
  assert.deepEqual(
    spawnableTypes('pilot-problem-analyst').sort(),
    ['Explore', 'pilot:code-explorer', 'pilot:docs-lookup', 'pilot:pilot-explorer'],
  );
  // Its Confirm step loads diagnosing-bugs with the Skill tool, which a tools list without
  // `Skill` silently withholds (QA saw 0 Skill calls in 3 live runs).
  const tools = fieldOf(analyst, 'tools').split(',').map((entry) => entry.trim());
  assert.ok(tools.includes('Skill'), 'agents/pilot-problem-analyst.md must grant the Skill tool');
});

// opportunity-analyst S3 (spec 3, L1, L7): the opportunity analyst preloads its own method and
// spawns the same four read-only children; it loads problem-analysis for its logbook by Skill.
test('the opportunity analyst preloads opportunity-analysis and spawns only its four read-only children', () => {
  const analyst = agentSource('pilot-opportunity-analyst');
  assert.equal(fieldOf(analyst, 'model'), 'opus');
  assert.match(fieldOf(analyst, 'skills') ?? '', /\bopportunity-analysis\b/);
  assert.deepEqual(
    spawnableTypes('pilot-opportunity-analyst').sort(),
    ['Explore', 'pilot:code-explorer', 'pilot:docs-lookup', 'pilot:pilot-explorer'],
  );
  const tools = fieldOf(analyst, 'tools').split(',').map((entry) => entry.trim());
  assert.ok(tools.includes('Skill'), 'agents/pilot-opportunity-analyst.md must grant the Skill tool');
});

// self-right S1 (L1): the deck starts the self-righter with nobody watching, so it holds no deck tool and spawns nothing.
test('the self-righter holds seven built-ins and nothing else', () => {
  const source = agentSource('pilot-self-righter');
  assert.equal(fieldOf(source, 'name'), 'pilot-self-righter');
  const tools = fieldOf(source, 'tools').split(',').map((entry) => entry.trim());
  assert.deepEqual(tools, ['Read', 'Grep', 'Glob', 'Edit', 'Write', 'Bash', 'Skill']);
});

// self-right S2 (spec 10, L1): the second reader judges a fix it can neither change nor hand to another agent.
test('the self-right reader holds four built-ins and none that writes', () => {
  const source = agentSource('pilot-self-right-reader');
  assert.equal(fieldOf(source, 'name'), 'pilot-self-right-reader');
  const tools = fieldOf(source, 'tools').split(',').map((entry) => entry.trim());
  assert.deepEqual(tools, ['Read', 'Grep', 'Glob', 'Bash']);
});

// cloudflare-security-audit S3 (spec 5, A4): a sweep reviewer reads every file of an untrusted
// repository, so it holds no tool that writes, runs or spawns.
test('the sweep reviewer cannot write or run', () => {
  const tools = fieldOf(agentSource('sweep-reviewer'), 'tools').split(',').map((entry) => entry.trim());
  assert.deepEqual(tools.sort(), ['Glob', 'Grep', 'Read']);
});

// cloudflare-security-audit S3 (A4): the sweeper's only child is the sweep reviewer, and its
// budget of 8 is written where the other child budgets are, in the shipped rule.
test('the sweeper spawns only the sweep reviewer', () => {
  assert.deepEqual(spawnableTypes('security-sweeper'), ['pilot:sweep-reviewer']);
  for (const name of ['security-sweeper', 'sweep-reviewer']) {
    assert.ok(spawnableTypes().includes(`pilot:${name}`), `agents/pilot.md cannot spawn pilot:${name}`);
  }
});

/**
 * An MCP tool an agent's prose tells it to call, and whether its `tools:` field actually
 * grants it. Two forms grant: the exact tool name, or the server it belongs to
 * (`mcp__plugin_pilot_deck` grants every tool on that server). A third form — `mcp__*` —
 * grants nothing at all: the harness drops it silently, and the agent starts with no MCP
 * tools and no error to say why.
 *
 * That is not a hypothetical. A live run of `pilot:pilot-qa` came up with **13 tools, 0
 * of them MCP**, and the agent stopped and reported it could reach neither the deck nor
 * a browser; the same run's `pilot:pilot` — which names its servers properly — came up
 * with 77 tools, 64 of them MCP. Nothing in the package noticed, because an instruction
 * file that addresses a tool it was never granted still reads perfectly.
 */
const mcpAddressesIn = (source) => [
  ...new Set(
    // The hyphen is load-bearing: the server is `chrome-devtools`, and a character class
    // without it matches nothing in the one address both these agents live by. The `*` is
    // the form the prose uses for "every tool on this server", and it is granted by the
    // server entry rather than by name.
    (source.slice(source.indexOf('\n---', 4)).match(/mcp__[a-z0-9_-]+__[a-z0-9_*-]+/gi) ?? []).map(
      (address) => address.replace(/_+$/, ''),
    ),
  ),
];

const grantsMcp = (tools, address) => {
  const server = address.slice(0, address.indexOf('__', 5));
  return tools.includes(address) || tools.includes(server);
};

test('every MCP tool a crew agent is told to call is one its own tools field grants', () => {
  for (const name of CREW) {
    const source = agentSource(name);
    const tools = fieldOf(source, 'tools')
      .split(',')
      .map((entry) => entry.trim());

    assert.ok(
      !tools.includes('mcp__*'),
      `agents/${name}.md grants \`mcp__*\`, which the harness drops silently — name the ` +
        'servers (mcp__plugin_pilot_deck) or the tools instead',
    );

    for (const address of mcpAddressesIn(source)) {
      assert.ok(
        grantsMcp(tools, address),
        `agents/${name}.md tells the agent to call ${address}, which its tools field does not grant`,
      );
    }
  }
});

// pilot-develop-line S4 (spec 3; A3, A8): a slice reaches `feat/<slug>` as a pushed branch `pilot integrate`
// merges, never as a PR, so no agent file may still describe one.

test('every skill a crew agent preloads is one this package ships', () => {
  for (const name of CREW) {
    const declared = fieldOf(agentSource(name), 'skills');
    if (!declared) continue;
    for (const skill of declared.replace(/[[\]]/g, '').split(',')) {
      const clean = skill.trim().replace(/^pilot:/, '');
      if (!clean) continue;
      assert.ok(
        fs.existsSync(path.join(ROOT, 'skills', clean, 'SKILL.md')),
        `agents/${name}.md preloads ${clean}, which this package does not ship`,
      );
    }
  }
});

test('the crew resolves its own package by variable, never by a path on one machine', () => {
  const { ok, failures } = checkReferences(ROOT);
  assert.deepEqual(failures, [], 'reference problems in the shipped surface');
  assert.ok(ok);
});

test('every plugin-root path the crew names is a file this package actually ships', () => {
  const found = pluginRootPaths(ROOT);
  assert.ok(found.length > 0, 'no plugin-root path is referenced anywhere');
  for (const { file, target } of found) {
    // A JSON string's escaped closing quote is not part of the path: on POSIX `x.js\` is another file.
    assert.doesNotMatch(target, /\\/, `${file} names ${target}, a path with a backslash in it`);
    assert.ok(fs.existsSync(path.join(ROOT, target)), `${file} points at ${target}, which does not exist`);
  }
  assert.ok(
    found.some(({ file }) => file === 'agents/pilot.md'),
    'the pilot must reach its rules through the plugin root',
  );
});

/**
 * A tree with one instance of every way a file can work here and nowhere else, plus a
 * clean file that has to survive the sweep.
 *
 * The two tests above run the checker over a tree that is correct by construction, so
 * they can only ever watch it pass — and a checker that has never been seen to fail is
 * not evidence about the surface, it is a green tick. This is the other half: the
 * failure path, with the exact line of every planted fault known in advance.
 *
 * The forbidden addresses are spelled out here rather than assembled from pieces the way
 * `scripts.test.mjs` does, because `SURFACE` is `agents`, `skills`, `rules`, `commands`,
 * `hooks` and `.mcp.json` — `scripts/` is in none of them, so nothing scans this file and
 * these strings are fixture data rather than a reference.
 */
function plantedFaults(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-references-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'agents'));

  const write = (rel, lines) => fs.writeFileSync(path.join(root, rel), lines.join('\n'), 'utf8');

  write('agents/upstream.md', [
    '---',
    'name: upstream',
    '---',
    '',
    'Review the diff with ecc:code-review before committing.',
    '',
    'Write the failing test first, the way mattpocock-skills:tdd puts it.',
  ]);

  write('agents/machine.md', [
    '---',
    'name: machine',
    '---',
    '',
    'The orchestration rule is at C:\\Users\\Someone\\.claude\\rules\\orchestration.md.',
    '',
    'On the other machine it is at /home/someone/.claude/rules/orchestration.md.',
    '',
    'Which plugin is installed is in ~/.claude/plugins/installed_plugins.json.',
  ]);

  write('agents/dangling.md', [
    '---',
    'name: dangling',
    '---',
    '',
    'Read ${CLAUDE_PLUGIN_ROOT}/skills/not-shipped/SKILL.md before you start.',
  ]);

  write('agents/clean.md', [
    '---',
    'name: clean',
    '---',
    '',
    'Read ${CLAUDE_PLUGIN_ROOT}/agents/clean.md, which is this file.',
    '',
    'The rule for a language is ${CLAUDE_PLUGIN_ROOT}/rules/<name>.md, whichever applies.',
  ]);

  return root;
}

test('the checker names every planted fault, with its file and its line', (t) => {
  const root = plantedFaults(t);

  const { ok, failures, checked, references } = checkReferences(root, ['agents']);

  assert.equal(ok, false, 'a tree with five forbidden patterns in it is not a clean tree');
  assert.deepEqual(failures, [
    'agents/machine.md:5: "C:\\\\Users\\\\S" names one machine\'s home directory; use ${CLAUDE_PLUGIN_ROOT}',
    'agents/machine.md:7: "/home/s" names one machine\'s home directory; use ${CLAUDE_PLUGIN_ROOT}',
    'agents/machine.md:9: "installed_plugins.json" reads the harness\'s private plugin registry at runtime; use ${CLAUDE_PLUGIN_ROOT}',
    'agents/upstream.md:5: "ecc:" addresses a plugin this package does not ship; use the pilot: name it vendored to',
    'agents/upstream.md:7: "mattpocock-skills:" addresses a plugin this package does not ship; use the skills/ copy it vendored to',
    'agents/dangling.md:5: ${CLAUDE_PLUGIN_ROOT}/skills/not-shipped/SKILL.md is not a file this package ships',
  ]);

  assert.deepEqual(
    checked,
    ['agents/clean.md', 'agents/dangling.md', 'agents/machine.md', 'agents/upstream.md'],
    'every file in the tree is read, including the clean one',
  );
  assert.equal(references, 2, 'the resolvable path and the dangling one; the placeholder is not one');
  assert.ok(
    !failures.some((failure) => failure.startsWith('agents/clean.md')),
    'a resolvable path and a placeholder are both fine, and neither may be reported',
  );
});

test('run as a command, the checker says what is wrong and exits non-zero', (t) => {
  const root = plantedFaults(t);
  const script = path.join(ROOT, 'scripts', 'check-references.mjs');

  let status = 0;
  let stderr = '';
  let stdout = '';
  try {
    stdout = execFileSync(process.execPath, [script, 'agents'], { cwd: root, encoding: 'utf8' });
  } catch (err) {
    status = err.status;
    stdout = err.stdout;
    stderr = err.stderr;
  }

  assert.equal(status, 1, 'a surface with dead references must fail the gate that checks it');
  assert.match(stdout, /4 file\(s\) checked; 2 plugin-root reference\(s\) resolved\./);
  assert.match(stderr, /^FAIL agents\/machine\.md:5: /m);
  assert.match(stderr, /6 reference problem\(s\) in agents$/m);
});

/**
 * crew-voice-rules S11 (spec 11, 12; L14): a rules file is copied into a fresh install's
 * `~/.claude/rules/`, where there is no CLAUDE.md, no `rules/common/` and only the skills
 * this package ships. A re-sync from upstream brings those references back, so each
 * kind is planted beside lines of the same shape that do resolve, and only the dead
 * one may be named.
 */
function plantedRules(t, line) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-rules-references-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (rel, lines) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), lines.join('\n'), 'utf8');
  };

  write('skills/tdd-workflow/SKILL.md', ['---', 'name: tdd-workflow', '---']);
  write('rules/typescript/coding-style.md', ['# TypeScript coding style']);
  write('rules/react/hooks.md', ['# React hooks']);
  write('rules/react/coding-style.md', [
    '# React coding style',
    '',
    '> This file extends [typescript/coding-style.md](../typescript/coding-style.md).',
    'See [hooks.md](./hooks.md#rules) and [the guide](https://react.dev/learn/thinking-in-react.md).',
    'Each language has its own [file](../<name>/coding-style.md).',
    'See skill: `tdd-workflow` for the loop; the skill is skills/tdd-workflow/SKILL.md.',
    line,
  ]);
  return root;
}

test('a planted CLAUDE.md reference in a rules file goes red', (t) => {
  const root = plantedRules(t, 'Follow the project CLAUDE.md before this file.');
  const { ok, failures } = checkReferences(root, ['rules']);
  assert.equal(ok, false);
  assert.deepEqual(failures, [
    'rules/react/coding-style.md:7: "CLAUDE.md" defers to a CLAUDE.md a fresh install does not have',
  ]);
});

test('a planted dead relative link goes red', (t) => {
  const root = plantedRules(t, '> This file extends [common/coding-style.md](../common/coding-style.md).');
  const { ok, failures } = checkReferences(root, ['rules']);
  assert.equal(ok, false);
  assert.deepEqual(failures, [
    'rules/react/coding-style.md:7: ../common/coding-style.md does not resolve beside this file',
  ]);
});

test('a dead relative link with a title, in angle brackets or as a reference definition goes red', (t) => {
  const root = plantedRules(t, [
    'See [style](../common/style.md "the common style").',
    'See [hooks](<../common/hooks.md>) and [real](<./hooks.md>).',
    '[testing]: ../common/testing.md',
  ].join('\n'));
  const { failures } = checkReferences(root, ['rules']);
  assert.deepEqual(failures, [
    'rules/react/coding-style.md:7: ../common/style.md does not resolve beside this file',
    'rules/react/coding-style.md:8: ../common/hooks.md does not resolve beside this file',
    'rules/react/coding-style.md:9: ../common/testing.md does not resolve beside this file',
  ]);
});

test('a planted unshipped skill: goes red', (t) => {
  const root = plantedRules(
    t,
    'See skill: `react-patterns`; ECC skills: `tdd-workflow`, `frontend-patterns`; skills/api-design/SKILL.md.',
  );
  const { ok, failures } = checkReferences(root, ['rules']);
  assert.equal(ok, false);
  assert.deepEqual(failures, [
    'rules/react/coding-style.md:7: skill `react-patterns` is not one skills/ ships',
    'rules/react/coding-style.md:7: skill `api-design` is not one skills/ ships',
    'rules/react/coding-style.md:7: skill `frontend-patterns` is not one skills/ ships',
  ]);
});

test('a bare skill name, a skills: list without ECC and a singular ECC skill: go red', (t) => {
  const root = plantedRules(t, ['See skill: nope', 'Skills: `tdd-workflow`, `gone`', 'ECC skill: `lost`'].join('\n'));
  assert.deepEqual(checkReferences(root, ['rules']).failures, [
    'rules/react/coding-style.md:7: skill `nope` is not one skills/ ships',
    'rules/react/coding-style.md:9: skill `lost` is not one skills/ ships',
    'rules/react/coding-style.md:8: skill `gone` is not one skills/ ships',
  ]);
});

test('a dead link with a #fragment goes red, and an absolute path is not checked', (t) => {
  const root = plantedRules(t, 'See [a](../common/a.md#top) and [b](/abs/none.md).');
  assert.deepEqual(checkReferences(root, ['rules']).failures, [
    'rules/react/coding-style.md:7: ../common/a.md does not resolve beside this file',
  ]);
});

test('the real tree is green', () => {
  const { ok, failures, checked } = checkReferences(ROOT, ['rules']);
  assert.ok(checked.length > 100, 'every rules file is read');
  assert.ok(ok, failures.join('\n'));
});

test('the explorer may answer on a thread and hold none (L10)', () => {
  const explorer = agentSource('pilot-explorer');
  assert.match(fieldOf(explorer, 'tools'), /mcp__plugin_pilot_deck__deck_reply/, 'the explorer answers a question where it was asked');
  assert.doesNotMatch(fieldOf(explorer, 'tools'), /deck_(post|wait|resolve|read)/, 'and holds no thread');
});

test('the teacher owns its lesson thread: it posts, waits on and closes that one, and reads no other', () => {
  // Small ticket itm_9aaece4a409c, ADR 0053. The teaching moved out of the pilot's
  // thread into a `lesson` the teacher posts and owns, so the teacher now holds the
  // three tools an owner needs. Its wait hears only threads it owns (ADR 0041), so
  // it swallows nothing meant for the pilot; it still has no `deck_read`.
  // crew-waits L12: it waits through `pilot wait` in Bash, so `deck_wait` left the list.
  const teacher = agentSource('pilot-teacher');
  const tools = fieldOf(teacher, 'tools')
    .split(',')
    .map((entry) => entry.trim());

  assert.deepEqual(
    tools,
    [
      'Read', 'Grep', 'Glob', 'Bash', 'ToolSearch', 'SendMessage',
      'mcp__plugin_pilot_deck__deck_post', 'mcp__plugin_pilot_deck__deck_reply',
      'mcp__plugin_pilot_deck__deck_resolve',
    ],
    'read the repository, post, hold and close its lesson, report to main: nothing that reads the deck',
  );
  assert.equal(fieldOf(teacher, 'model'), 'sonnet', 'a lesson from a brief is not Opus work');
  assert.match(fieldOf(teacher, 'skills'), /teaching-a-decision/, 'the teacher preloads the skill that shapes the lesson');
});

test('QA loads `diagnosing-bugs` on demand, not at spawn (independence L8)', () => {
  // Most QA runs fix nothing, so a preloaded diagnosis loop is paid for and never read.
  const qa = agentSource('pilot-qa');
  // lint: the skills field does not preload it
  assert.doesNotMatch(fieldOf(qa, 'skills'), /diagnosing-bugs/, 'pilot-qa still preloads diagnosing-bugs');
});

// --- debug-workflow S1 (spec 1, 2; L6, L7, L11): the crew's bug path ---

test('the implementer loads diagnosing-bugs on demand', () => {
  // The implementer loads the bug path on a `regression`; most slices fix no bug, so a
  // preload would be paid and never read (L6).
  const implementer = agentSource('pilot-implementer');
  // lint: the skills field does not preload it
  assert.doesNotMatch(fieldOf(implementer, 'skills'), /diagnosing-bugs/, 'L6: pilot-implementer preloads diagnosing-bugs');
});

test('neither the implementer nor the fundamentalist can post on the deck', () => {
  for (const name of ['pilot-implementer', 'pilot-fundamentalist']) {
    assert.doesNotMatch(fieldOf(agentSource(name), 'tools'), /deck_post/, `spec 7: agents/${name}.md can post on the deck`);
  }
});

test('the runner ships on Haiku and never writes', () => {
  // cheaper-crew S2 (spec 2, L3): the fundamentalist's six tool runs on the cheapest model,
  // with a shell to run them and nothing that edits a file or reaches the network.
  const source = read('agents/pilot-evidence-runner.md');
  assert.equal(fieldOf(source, 'name'), 'pilot-evidence-runner');
  assert.equal(fieldOf(source, 'model'), 'haiku');
  const tools = fieldOf(source, 'tools').split(',').map((tool) => tool.trim()).sort();
  assert.deepEqual(tools, ['Bash', 'Glob', 'PowerShell', 'Read'], 'Bash, PowerShell, Read and Glob only');
});
