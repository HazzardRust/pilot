// private-run-files S6, spec 5, L8: `pilot integrate`, its `--trial`, `pilot sync`, `pilot land` and `pilot handoff` read what they
// would push for personal text first. A refusal names the place on its one line, pushes nothing and merges nothing.
// Every case runs against a scratch bare origin; the name is made up and each path is built from parts.

// The fixture seam imports fake-home.mjs first.
import { gitFixture } from './lib/git-fixture.mjs';
import { commitFile, fakeGh, git, land, passing, repos } from './lib/land-repos.mjs';
import { seed } from './lib/seed.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

import { githubHost } from '../../deck/host-github.mjs';
import { ensureSecret } from '../../hooks/lib/deck-secret.js';

import { pushCheckEnv, withoutPushCheck } from '../../hooks/push-check.js';

const { integrate, trial } = await import('../integrate.mjs');
const { handoff } = await import('../handoff.mjs');
const { sync } = await import('../sync.mjs');

const NAME = 'marwick';
const FOLDER = ['C:', 'Users', NAME, 'notes'].join('/');
const quiet = { test: passing, install: () => {}, host: githubHost((args) => (args[0] === 'pr' ? '[]' : 'me\n')) };

/** A clone on `feat/x` and a pushed `slice/a` whose first commit adds `text` and whose second takes it out again. */
const sliced = (t, text) => gitFixture(t, `personal-push:${text === FOLDER}`, (dir) => {
  const { origin } = seed(dir, [
    { branch: 'feat/x', files: { 'base.txt': 'base\n' }, message: 'base' },
    { branch: 'slice/a', files: { 'a.md': `first\n${text}\n` }, message: 'the slice' },
    { branch: 'slice/a', files: { 'a.md': 'first\n' }, message: 'take it out' },
  ], { main: 'feat/x', pilot: 'feat/x' });
  const work = path.join(dir, 'work');
  git(dir, 'clone', '-q', '-b', 'feat/x', origin, work);
  return { origin, work };
});

/** Every ref of `origin` with its sha: equal before and after when nothing was pushed or deleted. */
const refs = (origin) => git(origin, 'for-each-ref', '--format=%(refname) %(objectname)');

const named = (line, place) => {
  assert.ok(line.includes(place), line);
  assert.ok(!line.includes(NAME), 'the text itself is not repeated');
  assert.doesNotMatch(line, /\n/, 'one line');
};

test('integrate refuses a slice pushed unread, before it merges anything', (t) => {
  const { origin, work } = sliced(t, FOLDER);
  const [before, head] = [refs(origin), git(work, 'rev-parse', 'HEAD')];
  const result = integrate('slice/a', { cwd: work, ...quiet, test: `node -e "process.exit(9)"` });
  assert.equal(result.ok, false);
  named(result.line, 'a.md:2 user folder');
  assert.match(result.line, /^NOT integrated slice\/a: .*; nothing merged or pushed$/);
  assert.deepEqual([refs(origin), git(work, 'rev-parse', 'HEAD'), git(work, 'status', '--porcelain')], [before, head, '']);
});

test('integrate refuses a trailer, and a commit made on the feature branch by hand', (t) => {
  const { origin, work } = sliced(t, 'nothing');
  const before = refs(origin);
  const trailer = integrate('slice/a', { cwd: work, ...quiet, trailers: [`Reviewed-by: a reviewer in ${FOLDER}`] });
  assert.equal(trailer.ok, false);
  named(trailer.line, 'trailer:1 user folder');
  commitFile(work, 'b.md', `${FOLDER}\n`, 'by hand');
  const byHand = integrate(undefined, { cwd: work, ...quiet });
  assert.equal(byHand.ok, false);
  named(byHand.line, 'b.md:1 user folder');
  const tried = trial({ cwd: work });
  assert.equal(tried.ok, false);
  named(tried.line, 'b.md:1 user folder');
  assert.equal(refs(origin), before, 'nothing pushed by any of the three');
});

test("integrate refuses a slice whose name in the run record would put personal text in the merge's subject", (t) => {
  const { origin, work } = sliced(t, 'nothing');
  const before = refs(origin);
  const record = path.join(work, 'docs', 'design', 'x', 'run.json');
  fs.mkdirSync(path.dirname(record), { recursive: true });
  fs.writeFileSync(record, JSON.stringify({ feature: 'x', slices: [{ slice: `S1 Read ${FOLDER}`, branch: 'slice/a' }] }));
  const result = integrate('slice/a', { cwd: work, ...quiet });
  assert.equal(result.ok, false);
  named(result.line, 'subject:1 user folder');
  assert.equal(refs(origin), before);
});

test('sync refuses what the lander wrote to resolve a conflict, before the tests, and keeps it', (t) => {
  const { origin, work } = gitFixture(t, 'personal-push:conflict', (dir) => {
    const { origin } = seed(dir, [
      { branch: 'main', files: { 'shared.md': 'one\n' }, message: 'main' },
      { branch: 'pilot', files: { 'shared.md': 'pilot\n' }, message: 'pilot' },
      { branch: 'main', files: { 'shared.md': 'main\n' }, message: 'main again' },
    ]);
    const work = path.join(dir, 'work');
    git(dir, 'clone', '-q', origin, work);
    return { origin, work };
  });
  const run = () => sync({ cwd: work, git: (args) => git(work, ...args), test: 'node -e "process.exit(9)"' });
  const keep = `${work}-sync`;
  assert.throws(run, (err) => err.exitCode === 3);
  commitFile(keep, 'shared.md', `resolved\n${FOLDER}\n`, 'resolve');
  const before = refs(origin);
  assert.throws(run, (err) => {
    named(err.message, 'shared.md:2 user folder');
    return err.exitCode === 1;
  });
  assert.equal(refs(origin), before);
  assert.equal(fs.existsSync(keep), true, 'the resolution is kept');
});

test('integrate takes a clean slice where the feature branch and its base already hold old text', (t) => {
  const { origin, work } = sliced(t, 'nothing');
  commitFile(work, 'base.md', `${FOLDER}\n`, 'on pilot before the check was there');
  git(work, 'push', '-q', 'origin', 'HEAD:pilot');
  git(work, 'reset', '-q', '--hard', 'HEAD~1');
  git(work, 'merge', '-q', '--no-ff', 'origin/pilot', '-m', 'Merge base pilot'); // taken, and not pushed yet
  commitFile(work, 'old.md', `${FOLDER}\n`, 'pushed before the check was there');
  git(work, 'push', '-q', 'origin', 'feat/x');
  const result = integrate('slice/a', { cwd: work, ...quiet });
  assert.equal(result.ok, true, result.line);
  assert.equal(git(origin, 'rev-parse', 'feat/x'), git(work, 'rev-parse', 'HEAD'));
});

test('each push is scanned once: an integrate in a pilot session, and a plain push', (t) => {
  const { work } = sliced(t, 'nothing');
  const trace = path.join(path.dirname(work), 'trace');
  const plain = withoutPushCheck(process.env);
  t.after(() => {
    for (const name of Object.keys(process.env)) if (!(name in plain)) delete process.env[name];
    Object.assign(process.env, plain);
  });
  /** How many scans `run` makes in a pilot session: each is one `git log` with the scan's own mark. */
  const scans = (run) => {
    fs.rmSync(trace, { force: true });
    Object.assign(process.env, pushCheckEnv(process.env), { GIT_TRACE: trace });
    run();
    return fs.readFileSync(trace, 'utf8').split('\n').filter((line) => /built-in: git log .*--format=pilot-/.test(line)).length;
  };
  assert.equal(scans(() => assert.equal(integrate('slice/a', { cwd: work, ...quiet }).ok, true)), 1);
  assert.equal(Object.keys(process.env).some((name) => /^GIT_CONFIG_(?:COUNT|KEY)/.test(name)), false, 'no check setting left once clean');
  commitFile(work, 'c.md', 'c\n', 'c');
  assert.equal(scans(() => git(work, 'push', '-q', 'origin', 'HEAD')), 1);
});

test('land refuses before anything is pushed, main into pilot included', (t) => {
  const { origin, seed: other, gitIn, a: work } = repos(t, 'a');
  commitFile(other, 'm2.txt', 'm2\n', 'main moves');
  git(other, 'push', '-q', 'origin', 'main');
  commitFile(work, 'b.md', `${FOLDER}\n`, 'personal');
  git(work, 'push', '-q', 'origin', 'feat/a'); // pushed from the user's own terminal
  const before = refs(origin);
  assert.throws(() => land({ cwd: work, git: gitIn(work), host: fakeGh().host, test: passing }), (err) => {
    named(err.message, 'b.md:1 user folder');
    assert.match(err.message, /^NOT landed: .*; nothing pushed$/);
    return err.exitCode === 1;
  });
  assert.equal(refs(origin), before);
});

test('handoff refuses before it pushes or posts', async (t) => {
  const { origin, work } = sliced(t, 'nothing');
  commitFile(work, 'b.md', `${FOLDER}\n`, 'personal');
  ensureSecret();
  const posts = [];
  const deck = http.createServer((request, response) => {
    if (request.method === 'POST') posts.push(request.url);
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify({ record: { feature: 'x', slug: 'x', worktree: work, next: 'go on' } }));
  });
  await new Promise((resolve) => deck.listen(0, '127.0.0.1', resolve));
  const port = process.env.PILOT_DECK_PORT;
  process.env.PILOT_DECK_PORT = String(deck.address().port);
  t.after(() => {
    deck.close();
    if (port === undefined) delete process.env.PILOT_DECK_PORT;
    else process.env.PILOT_DECK_PORT = port;
  });
  const before = refs(origin);
  const result = await handoff({ cwd: work, env: {} });
  assert.equal(result.ok, false);
  named(result.line, 'b.md:1 user folder');
  assert.deepEqual([refs(origin), posts], [before, []]);
});
