/**
 * `pilot doctor`'s host row (other-host S9, spec 1 and 6). The git config and the host CLI's answers are fakes;
 * nothing here runs `gh` or `glab`.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { checkAll } from '../doctor.mjs';
import { hostRow } from '../doctor-host.mjs';
import { hostFor } from '../host.mjs';

const TOKEN_LINE = 'Token: ghp_SECRET0123456789abcdefghijklmnopqrstuv';

function passing(overrides = {}) {
  return {
    platform: 'linux',
    run: () => assert.fail('no Defender probe off Windows'),
    root: '/home/dev/projects',
    nodeVersion: '22.13.0',
    engines: '>=22.13.0',
    resolveDep: () => true,
    storeDir: '/home/dev/.claude/pilot',
    canWrite: () => true,
    onPath: () => true,
    probe: async () => ({ state: 'none' }),
    readSettings: () => ({}),
    ...overrides,
  };
}

/** A `git` over a config of `host` (null: unset, `git config --get` exits 1), `own` when the repository itself sets it, and an `origin` at `url` (null: none). */
const gitConfigured = (host, url = null, own = false) => (args) => {
  if (args[0] === 'remote') {
    assert.deepEqual(args, ['remote', 'get-url', 'origin']);
    if (url === null) throw Object.assign(new Error('no such remote'), { status: 2 });
    return `${url}\n`;
  }
  const local = args.includes('--local');
  assert.deepEqual(args, ['config', ...(local ? ['--local'] : []), '--get', 'pilot.host']);
  if (host === null || (local && !own)) throw Object.assign(new Error('no value'), { status: 1 });
  return `${host}\n`;
};

/** The real adapters over a fake CLI runner that prints `out` on stdout and exits `ok`. */
const hostOver = (out, ok = true) => (cwd, { git }) =>
  hostFor(cwd, {
    git,
    run: () => {
      if (!ok) throw new Error('not signed in');
      return out;
    },
  });

test('none checks no host CLI', async () => {
  const asked = [];
  const rows = await checkAll(passing({ git: gitConfigured('none'), onPath: (cmd) => (asked.push(cmd), true) }));
  const host = rows.filter((r) => r.name === 'host');
  assert.equal(host.length, 1);
  assert.equal(host[0].verdict, 'pass');
  assert.match(host[0].detail, /none/);
  assert.ok(!asked.includes('gh') && !asked.includes('glab'), asked.join());
  assert.ok(!rows.some((r) => /^(gh|glab)\b/.test(r.name)), rows.map((r) => r.name).join());
});

test('gitlab names glab', async () => {
  const rows = await checkAll(passing({ git: gitConfigured('gitlab'), onPath: (cmd) => cmd !== 'glab' }));
  const host = rows.find((r) => r.name === 'host');
  assert.equal(host.verdict, 'fail');
  assert.match(`${host.detail} ${(host.steps ?? []).join(' ')}`, /glab/);
});

test('signed in prints no token', async () => {
  const rows = await checkAll(passing({ git: gitConfigured(null), hostFor: hostOver(TOKEN_LINE) }));
  const host = rows.find((r) => r.name === 'host');
  assert.equal(host.verdict, 'pass');
  // The forge by name, never `undefined` (QA: the row read the adapter's dropped `name`).
  assert.equal(host.detail, 'github: gh signed in');
  assert.ok(!JSON.stringify(rows).includes('ghp_'), JSON.stringify(host));
});

test('a remote that is not on GitHub is not passed as GitHub', () => {
  const asked = (url, set = null, own = false) => {
    const host = hostRow({ git: gitConfigured(set, url, own), hostFor: hostOver('Logged in'), onPath: () => true });
    assert.ok(!/me:|hunter2/.test(JSON.stringify(host)), 'no user or token');
    return `${host.verdict} ${/[\w.-]+(?=, )/.exec(host.detail)?.[0] ?? ''}`.trim();
  };
  assert.equal(asked('https://me:hunter2@gitlab.com/o/r.git'), 'fail gitlab.com');
  assert.equal(asked('git@gitlab.acme.io:o/r.git'), 'fail gitlab.acme.io');
  assert.equal(asked('https://me:hunter2@git.acme.io:8443/o/r.git'), 'warn git.acme.io');
  assert.equal(asked('ssh://git@git.acme.io:22/o/r.git'), 'warn git.acme.io');
  for (const url of ['https://github.com/o/r.git', 'git@github.com:o/r.git', 'ssh://git@ssh.github.com:443/o/r.git', 'C:/repos/r.git', '/srv/r.git', null]) {
    assert.equal(asked(url), 'pass', url);
  }
  assert.equal(asked('git@git.acme.io:o/r.git', 'github'), 'pass');
  assert.equal(asked('git@gitlab.com:o/r.git', 'gitlab'), 'pass');
  assert.equal(asked('git@gitlab.com:o/r.git', 'none'), 'pass');
  assert.equal(asked('git@gitlab.com:o/r.git', 'github'), 'fail gitlab.com', 'a global github does not speak for a GitLab remote');
  assert.equal(asked('git@gitlab.com:o/r.git', 'github', true), 'pass', "the repository's own does");
});

test('a failing probe whose error carries a token prints none of it', async () => {
  const leaky = (cwd, { git }) =>
    hostFor(cwd, {
      git,
      run: () => {
        throw Object.assign(new Error(TOKEN_LINE), { stderr: TOKEN_LINE });
      },
    });
  const rows = await checkAll(passing({ git: gitConfigured('gitlab'), hostFor: leaky }));
  assert.equal(rows.find((r) => r.name === 'host').verdict, 'fail');
  assert.ok(!JSON.stringify(rows).includes('ghp_'));
});

test('github off PATH fails naming gh', async () => {
  const rows = await checkAll(passing({ git: gitConfigured('github'), onPath: (cmd) => cmd !== 'gh' }));
  const host = rows.find((r) => r.name === 'host');
  assert.equal(host.verdict, 'fail');
  assert.match(host.detail, /gh/);
});

test('an unreadable PATH answer cannot tell', async () => {
  const rows = await checkAll(passing({ git: gitConfigured('github'), onPath: (cmd) => (cmd === 'gh' ? null : true) }));
  assert.equal(rows.find((r) => r.name === 'host').verdict, 'cannot tell');
});

test('a bad pilot.host value fails the row and names the key', async () => {
  const rows = await checkAll(passing({ git: gitConfigured('bitbucket') }));
  const host = rows.find((r) => r.name === 'host');
  assert.equal(host.verdict, 'fail');
  assert.match(host.detail, /pilot\.host/);
});

test('not signed in fails and names the CLI', async () => {
  const rows = await checkAll(passing({ git: gitConfigured('github'), hostFor: hostOver('', false) }));
  const host = rows.find((r) => r.name === 'host');
  assert.equal(host.verdict, 'fail');
  assert.match(`${host.detail} ${(host.steps ?? []).join(' ')}`, /gh/);
});
