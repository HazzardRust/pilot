/**
 * `pilot look snap` (ADR 0210), and its running pages and drawn check (picture-first S2).
 *
 * The surface adapter is a process start from a repo file's argv, so every test here hands
 * `snap` a recorder instead of `spawnSync` and asserts the argv it would have started; no test starts a browser. Each
 * test builds its own repository in the temp directory; none reads the real fixture.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { localUrl, look, readSurface, snap as snapReal } from '../look.mjs';

const picture = (name) => fileURLToPath(new URL(`./fixtures/png/${name}.png`, import.meta.url));

/** `snap` with what it wrote on stderr beside its result. */
async function snap(surface, screen, mode, out, options) {
  let err = '';
  const result = await snapReal(surface, screen, mode, out, { ...options, err: { write: (text) => { err += text; } } });
  return { ...result, err };
}

/** A repository (a `.git` marker) holding `files`, each a path and its text; returns its root. */
function repo(files) {
  const root = mkdtempSync(join(tmpdir(), 'look-'));
  mkdirSync(join(root, '.git'));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

const WEB = {
  name: 'web',
  tokens: 'tokens.json',
  rules: 'DESIGN.md',
  screens: { home: '#home' },
  open: { kind: 'web', page: 'index.html' },
};

/** A web surface at `ui/surface.json`, its fields overridden by `over`; returns the file's path. */
function surfaceFile(over = {}, extra = {}) {
  const root = repo({
    'ui/tokens.json': '{}',
    'ui/DESIGN.md': '# rules',
    'ui/index.html': '<html></html>',
    'ui/surface.json': JSON.stringify({ ...WEB, ...over }),
    ...extra,
  });
  return join(root, 'ui', 'surface.json');
}

/** A `spawnSync` stand-in that records each call, leaves the picture `shot` where the argv names one, and reports success. */
function recorder(shot = 'drawn') {
  const calls = [];
  const spawn = (command, args, options) => {
    calls.push({ command, args, options });
    const out = args.map((a) => a.replace('--screenshot=', '')).find((a) => a.endsWith('.png'));
    if (shot) copyFileSync(picture(shot), out);
    return { status: 0 };
  };
  return { calls, spawn };
}

const BROWSER = join(tmpdir(), 'fake-chromium');

/** Runs `fn` with `PILOT_LOOK_BROWSER` naming a fake browser, so the lookup finds one on any machine. */
async function withBrowser(fn) {
  const before = process.env.PILOT_LOOK_BROWSER;
  writeFileSync(BROWSER, '');
  process.env.PILOT_LOOK_BROWSER = BROWSER;
  try {
    return await fn();
  } finally {
    if (before === undefined) delete process.env.PILOT_LOOK_BROWSER;
    else process.env.PILOT_LOOK_BROWSER = before;
  }
}

test('an unknown screen is refused before any process starts', async () => {
  const surface = readSurface(surfaceFile({ screens: { home: '#home', inbox: '#inbox' } }));
  const { calls, spawn } = recorder();
  await assert.rejects(
    withBrowser(() => snap(surface, 'settings', 'light', join(tmpdir(), 'x.png'), { spawn })),
    /settings.*home, inbox/,
  );
  assert.equal(calls.length, 0);
});

test('an unknown mode is refused before any process starts', async () => {
  const surface = readSurface(surfaceFile());
  const { calls, spawn } = recorder();
  await assert.rejects(withBrowser(() => snap(surface, 'home', 'dusk', join(tmpdir(), 'x.png'), { spawn })), /dusk/);
  assert.equal(calls.length, 0);
});

test('the web adapter starts one headless browser with an argv', async () => {
  const surface = readSurface(surfaceFile());
  const out = join(tmpdir(), 'home-dark.png');
  for (const mode of ['light', 'dark']) {
    const { calls, spawn } = recorder();
    const result = await withBrowser(() => snap(surface, 'home', mode, out, { spawn }));
    assert.deepEqual(result, { status: 0, out, err: '' });
    assert.equal(calls.length, 1);
    const [{ command, args, options }] = calls;
    assert.equal(command, BROWSER);
    assert.ok(args.includes('--headless'));
    assert.ok(args.includes(`--screenshot=${out}`));
    const profile = args.find((a) => a.startsWith('--user-data-dir='));
    assert.ok(profile && profile.slice('--user-data-dir='.length).startsWith(tmpdir()), profile);
    assert.equal(args.includes('--force-dark-mode'), mode === 'dark');
    // A page that may read local files is given no network to send them on.
    assert.ok(args.includes('--proxy-server=127.0.0.1:9') && args.includes('--host-resolver-rules=MAP * ~NOTFOUND'));
    assert.match(args.at(-1), /^file:\/\/.*\/ui\/index\.html#home$/);
    assert.equal(options.shell, undefined);
  }
});

test('the web adapter refuses a route that is not a query or a fragment', async () => {
  const surface = readSurface(surfaceFile({ screens: { home: '/../../secret.html' } }));
  const { calls, spawn } = recorder();
  await assert.rejects(withBrowser(() => snap(surface, 'home', 'light', join(tmpdir(), 'x.png'), { spawn })), /route/);
  assert.equal(calls.length, 0);
});

test('the web adapter refuses when no browser is found', async () => {
  const surface = readSurface(surfaceFile());
  const { calls, spawn } = recorder();
  const before = process.env.PILOT_LOOK_BROWSER;
  process.env.PILOT_LOOK_BROWSER = join(tmpdir(), 'no-such-browser-here');
  try {
    await assert.rejects(snap(surface, 'home', 'light', join(tmpdir(), 'x.png'), { spawn }), /PILOT_LOOK_BROWSER/);
  } finally {
    if (before === undefined) delete process.env.PILOT_LOOK_BROWSER;
    else process.env.PILOT_LOOK_BROWSER = before;
  }
  assert.equal(calls.length, 0);
});

test('a command adapter substitutes only its placeholders', async () => {
  const file = surfaceFile({
    screens: { inbox: 'inbox; rm -rf ~' },
    open: { kind: 'command', argv: ['app', '--open', '{route}', '--mode={mode}', '--snap', '{out}', '{other}'] },
  });
  const surface = readSurface(file);
  const { calls, spawn } = recorder();
  const out = join(tmpdir(), 'inbox.png');
  assert.deepEqual(await snap(surface, 'inbox', 'dark', out, { spawn }), { status: 0, out, err: '' });
  assert.equal(calls.length, 1);
  const [{ command, args, options }] = calls;
  assert.equal(command, 'app');
  assert.deepEqual(args, ['--open', 'inbox; rm -rf ~', '--mode=dark', '--snap', out, '{other}']);
  assert.equal(options.shell, undefined);
  assert.equal(options.cwd, join(file, '..'));
});

test('a failed start is reported as a non-zero status', async () => {
  const surface = readSurface(surfaceFile({ open: { kind: 'command', argv: ['app'] } }));
  const out = join(tmpdir(), 'x.png');
  const spawn = () => ({ status: null, error: new Error('ENOENT') });
  assert.deepEqual(await snap(surface, 'home', 'light', out, { spawn }), { status: 1, out, err: 'pilot look: ENOENT\n' });
});

test('a surface.json escaping the repository is refused', () => {
  assert.throws(() => readSurface(surfaceFile({ tokens: join(tmpdir(), 'tokens.json') })), /tokens.*absolute/);
  assert.throws(() => readSurface(surfaceFile({ rules: '../../DESIGN.md' })), /rules.*outside/);
  const inside = readSurface(surfaceFile({ rules: '../DESIGN.md' }, { 'DESIGN.md': '# repo rules' }));
  assert.equal(inside.rules, join(inside.dir, '..', 'DESIGN.md'));
});

test('a surface.json outside any repository is refused', () => {
  const dir = mkdtempSync(join(tmpdir(), 'look-norepo-'));
  for (const f of ['tokens.json', 'DESIGN.md', 'index.html']) writeFileSync(join(dir, f), '');
  writeFileSync(join(dir, 'surface.json'), JSON.stringify(WEB));
  assert.throws(() => readSurface(join(dir, 'surface.json')), /repository/);
});

test('a surface without its ruleset is refused', () => {
  const { rules, ...noRules } = WEB;
  const root = repo({ 'tokens.json': '{}', 'index.html': '', 'surface.json': JSON.stringify(noRules) });
  assert.throws(() => readSurface(join(root, 'surface.json')), /rules/);
  assert.throws(() => readSurface(surfaceFile({ rules: 'MISSING.md' })), /rules.*MISSING\.md/);
});

test('a surface.json missing a key or of the wrong shape is refused', () => {
  assert.throws(() => readSurface(surfaceFile({ screens: undefined })), /screens/);
  assert.throws(() => readSurface(surfaceFile({ open: { kind: 'shell', line: 'x' } })), /open/);
  assert.throws(() => readSurface(surfaceFile({ open: { kind: 'command', argv: 'app --x' } })), /argv/);
  assert.throws(() => readSurface(join(tmpdir(), 'no-such', 'surface.json')), /surface\.json/);
});

/** Runs `fn` with the address of a server on this machine that answers `status`. */
async function withServer(status, fn) {
  const server = http.createServer((request, response) => { response.writeHead(status); response.end(); });
  await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
  try {
    return await fn(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((closed) => server.close(closed));
  }
}

const RUNNING = { screens: { home: '/', away: '//example.com/' }, open: { kind: 'running' } };
const shot = () => join(mkdtempSync(join(tmpdir(), 'look-out-')), 'x.png');

test("only this machine's own addresses are taken", async () => {
  for (const [text, href] of [
    ['http://127.0.0.1:3000/app', 'http://127.0.0.1:3000/app'],
    ['https://localhost', 'https://localhost/'],
    ['http://[::1]:8080', 'http://[::1]:8080/'],
  ]) assert.equal(localUrl(text).href, href);
  assert.equal(localUrl('http://127.0.0.1:3000', '/items?a=1#b').href, 'http://127.0.0.1:3000/items?a=1#b');
  for (const text of ['http://example.com', 'http://169.254.1.1', 'http://127.0.0.1.evil.com', 'http://user@127.0.0.1', 'http://:pw@127.0.0.1',
    'file:///C:/x.html', 'http://0.0.0.0', 'http://[::ffff:8.8.8.8]', '127.0.0.1:3000', '']) {
    assert.throws(() => localUrl(text), /only this machine's own/, text);
  }
  for (const route of ['//example.com', '\\\\example.com', 'http://127.0.0.1:4000/', '//me@127.0.0.1:3000/', 'file:///x']) {
    assert.throws(() => localUrl('http://127.0.0.1:3000', route), /leaves http:\/\/127\.0\.0\.1:3000/, route);
  }

  const surface = readSurface(surfaceFile(RUNNING));
  const { calls, spawn } = recorder();
  const refused = (screen, options, why) => assert.rejects(withBrowser(() => snap(surface, screen, 'light', shot(), { spawn, openFirst: spawn, ...options })), why);
  await refused('home', { at: 'http://example.com' }, /only this machine's own/);
  await refused('away', { at: 'http://127.0.0.1:1' }, /leaves/);
  await refused('home', {}, /no address/);
  for (const signIn of ['//host/share/in.html', '\\\\host\\share\\in.html']) await refused('home', { at: 'http://127.0.0.1:1', signIn }, /network path/);
  await refused('home', { at: 'http://127.0.0.1:1', signIn: picture('drawn') }, /not an \.html/);
  assert.equal(calls.length, 0);
});

test('a running page is opened with the outside shut', async () => {
  const file = surfaceFile(RUNNING);
  const surface = readSurface(file);
  const { calls, spawn } = recorder();
  const signIns = [];
  const openFirst = async (command, args, page, limitMs) => {
    signIns.push({ args, page, limitMs });
    await new Promise((done) => setTimeout(done, 30));
    return { status: 0 };
  };
  const signIn = join(file, '..', 'index.html');
  await withServer(401, async (at) => {
    const result = await withBrowser(() => snap(surface, 'home', 'dark', shot(), { spawn, openFirst, at, signIn }));
    assert.equal(result.status, 0, result.err);
    assert.equal(calls[0].args.at(-1), `${at}/`);
  });
  assert.equal(calls.length, 1);
  assert.ok(calls[0].args.some((a) => a.startsWith('--timeout=')));
  // The sign-in opens under the same limits and in the same profile, by its path.
  assert.match(signIns[0].page, /^file:\/\/.*\/ui\/index\.html$/);
  const profileOf = (args) => args.find((a) => a.startsWith('--user-data-dir='));
  assert.equal(profileOf(signIns[0].args), profileOf(calls[0].args));
  assert.equal(existsSync(profileOf(calls[0].args).slice('--user-data-dir='.length)), false);
  // One 10 s limit holds both starts: the picture has only what the sign-in left.
  assert.ok(signIns[0].limitMs <= 10_000 && calls[0].options.timeout < signIns[0].limitMs);
  for (const args of [signIns[0].args, calls[0].args]) {
    assert.ok(args.includes('--proxy-server=127.0.0.1:9'));
    assert.ok(args.includes('--proxy-bypass-list=<-loopback>;127.0.0.1;localhost;[::1]'));
    assert.ok(args.includes('--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost, EXCLUDE ::1'));
    assert.ok(!args.some((a) => a.startsWith('--virtual-time-budget') || a === '--allow-file-access-from-files'));
  }
});

test('a page that answers with an error is refused', async () => {
  const surface = readSurface(surfaceFile(RUNNING));
  const { calls, spawn } = recorder();
  const capture = (at) => withBrowser(() => snap(surface, 'home', 'light', shot(), { spawn, at }));
  const gone = await withServer(500, async (at) => {
    const result = await capture(at);
    assert.equal(result.status, 1);
    assert.match(result.err, /answered 500/);
    return at;
  });
  const silent = await capture(gone);
  assert.equal(silent.status, 1);
  assert.match(silent.err, /did not answer \(ECONNREFUSED\)/);
  assert.equal(calls.length, 0);
});

test('an empty picture is refused, on every kind', async () => {
  const kinds = { web: {}, command: { open: { kind: 'command', argv: ['app', '{out}'] } }, running: RUNNING };
  await withServer(200, async (url) => {
    for (const [kind, over] of Object.entries(kinds)) {
      const surface = readSurface(surfaceFile(over));
      const { calls, spawn } = recorder('blank');
      const result = await withBrowser(() => snap(surface, 'home', 'light', shot(), { spawn, at: kind === 'running' ? url : undefined }));
      assert.equal(calls.length, 1);
      assert.equal(result.status, 1, kind);
      assert.match(result.err, /did not draw: 0\.00% .* under 2%/);
      assert.equal(existsSync(result.out), false);
    }
  });
});

test('a capture that is stopped, or writes nothing, fails with its reason', async () => {
  const surface = readSurface(surfaceFile());
  let profile;
  const stopped = (command, args) => {
    profile = args.find((a) => a.startsWith('--user-data-dir=')).slice('--user-data-dir='.length);
    return { status: null, error: Object.assign(new Error('spawnSync ETIMEDOUT'), { code: 'ETIMEDOUT' }) };
  };
  const late = await withBrowser(() => snap(surface, 'home', 'light', shot(), { spawn: stopped }));
  assert.equal(late.status, 1);
  assert.match(late.err, /took too long/);
  assert.equal(existsSync(profile), false);
  const none = await withBrowser(() => snap(surface, 'home', 'light', shot(), { spawn: recorder(null).spawn }));
  assert.equal(none.status, 1);
  assert.match(none.err, /wrote no/);
});

test('a sign-in that is stopped at the limit takes no picture and leaves no profile', async () => {
  const file = surfaceFile(RUNNING);
  const { calls, spawn } = recorder();
  let profile;
  const openFirst = async (command, args) => {
    profile = args.find((a) => a.startsWith('--user-data-dir=')).slice('--user-data-dir='.length);
    return { error: Object.assign(new Error('late'), { code: 'ETIMEDOUT' }) };
  };
  const signIn = join(file, '..', 'index.html');
  const result = await withServer(401, (at) => withBrowser(() => snap(readSurface(file), 'home', 'light', shot(), { spawn, openFirst, at, signIn })));
  assert.equal(result.status, 1);
  assert.match(result.err, /took too long/);
  assert.equal(calls.length, 0);
  assert.equal(existsSync(profile), false);
});

test('look snap prints the picture it took, and refuses a flag without its value', async () => {
  const file = surfaceFile(RUNNING);
  const io = { text: '', write(t) { this.text += t; } };
  const out = shot();
  const { spawn } = recorder();
  const code = await withServer(200, (at) => withBrowser(() => look(['snap', file, 'home', '--at', at, '--out', out], { spawn, out: io, err: io })));
  assert.deepEqual([code, io.text], [0, `${out}\n`]);
  assert.equal(await look(['snap', file, 'home', '--at'], { spawn, out: io, err: io }), 2);
});
