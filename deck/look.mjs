/**
 * `pilot look`: the surface adapter (ui-design-workflow S1, ADR 0210).
 *
 * A surface's `surface.json` names its token file, its ruleset, its screens by start-up route,
 * and how to open one. `snap` captures a screen by starting one process from an argv, never a
 * shell line and never input sent to a window (L5, L7): `web` starts a headless Chromium found on
 * the machine with a temporary profile on a page file, `running` starts the same browser on a page
 * this machine already serves, with every other address shut off (ADR 0312), and `command` runs the file's argv template with only
 * `{route}`, `{mode}` and `{out}` substituted, each as one whole argv element's text. A picture that
 * is under 2% drawn is refused, whichever kind took it. `pair` joins pictures into one labelled image,
 * for comparing a screen with the one it copies.
 */

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { tmpdir } from 'node:os';
import { basename, delimiter, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';

import { hostPlatform } from '../hooks/lib/platform.js';
import { drawnShare, pngSize } from './png.mjs';
import { escapeHtml } from './ui/markdown.mjs';

const MODES = ['light', 'dark'];
const USAGE = 'usage: pilot look snap <surface.json> <screen> [--mode light|dark] [--out <png>]\n'
  + '                       [--at <url>] [--sign-in <file.html>]\n'
  + '       pilot look pair <png> <png> [<png>] [<png>] [--out <png>]\n'
  + '       pilot look apply <export.json> <surface.json>\n'
  + '       pilot look shape <surface.json>\n';
const LOOPBACK = ['127.0.0.1', 'localhost', '[::1]'];
/** Under this share of drawn cells a picture is empty (A6): empty pages measured 0.7% at most, real ones 14% at least. */
const MIN_DRAWN = 0.02;
/** How long a capture of a running page may take: its status check, its sign-in and its picture together (spec 2). */
const RUNNING_LIMIT_MS = 10_000;
/** How long a sign-in file has to forward to the page it signs in to, before its browser is closed. */
const SIGN_IN_WAIT_MS = 4_000;
/** How long after its load a running page is watched at least: what arrives up to 3 s after load is in the picture (spec 2). */
const SETTLE_MS = 3_250;
/** How long no request may be open before the page counts as done, so that what the last answer led to is drawn, or asked for. */
const QUIET_MS = 250;
/** What is kept of a capture's time for taking the picture and closing the browser. */
const PICTURE_MS = 2_500;
/** The height a pair keeps when a picture is taller, so that one small picture does not shrink the rest past reading. */
const PAIR_HEIGHT = 800;
/** The pixels a pair starts from at most: four 2560x1600 captures. */
const PAIR_PIXELS = 4 * 2560 * 1600;
/** The largest file `pair` leaves (spec 7), so that it can be attached to a thread. */
const PAIR_BYTES = 5_000_000;
/** The strip over each picture that holds its label, and the space round the pictures, in pixels; both grow with a pair taller than PAIR_HEIGHT. */
const [LABEL, GAP] = [56, 16];
const PLAYGROUND = join(dirname(fileURLToPath(import.meta.url)), '..', 'skills', 'ui-design', 'playground');
const TOKENS_JS = join(PLAYGROUND, 'tokens.js');

/**
 * The playground's leaf parser, `tokens.js`, run in a fresh `vm` context (L6) so the page and the
 * CLI share one parser; returns its `{ leaves, exportText, applyExport }`. The export it is later
 * handed is only ever parsed as text by it, never run.
 */
export function loadTokens() {
  const context = {};
  runInNewContext(readFileSync(TOKENS_JS, 'utf8'), context, { filename: TOKENS_JS });
  return context.tokens;
}

/**
 * `pilot look apply`: `exportFile` laid onto the surface's token file, written only when nothing
 * is refused. Returns `{ changed, refused }`.
 */
export function apply(exportFile, surface) {
  const current = readFileSync(surface.tokens, 'utf8');
  const { text, changed, refused } = loadTokens().applyExport(current, readFileSync(exportFile, 'utf8'));
  if (!refused.length && text !== current) writeFileSync(surface.tokens, text);
  return { changed: [...changed], refused: [...refused] };
}

/** The nearest directory at or above `dir` holding `.git` (a directory, or a worktree's file). */
function repositoryRoot(dir) {
  for (let at = dir; ; at = dirname(at)) {
    if (existsSync(join(at, '.git'))) return at;
    if (dirname(at) === at) return null;
  }
}

/** `value` resolved against `dir`, refused when absolute, missing, or outside `root` once links resolve. */
function insidePath(key, value, dir, root) {
  if (typeof value !== 'string' || value === '') throw new Error(`${key}: missing`);
  if (isAbsolute(value)) throw new Error(`${key}: ${value} is an absolute path; name it relative to the surface.json`);
  const path = resolve(dir, value);
  if (outside(root, path)) throw new Error(`${key}: ${value} is outside the repository`);
  if (!existsSync(path)) throw new Error(`${key}: ${value} does not exist`);
  if (outside(realpathSync(root), realpathSync(path))) throw new Error(`${key}: ${value} is outside the repository through a link`);
  return path;
}

/** Whether `path` lies outside the directory `root`. */
function outside(root, path) {
  const rel = relative(root, path);
  return rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel);
}

/**
 * Reads and checks a `surface.json`, returning its paths resolved. Throws naming the key on a
 * missing key or file, an absolute path, or a path outside the repository the file sits in.
 */
export function readSurface(file) {
  const path = resolve(file);
  let raw;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    throw new Error(`${file}: ${err.code === 'ENOENT' ? 'no such surface.json' : err.message}`);
  }
  const dir = dirname(path);
  const root = repositoryRoot(dir);
  if (root === null) throw new Error(`${file}: not inside a repository`);
  if (typeof raw?.name !== 'string' || raw.name === '') throw new Error('name: missing');
  const screens = raw.screens;
  if (!screens || typeof screens !== 'object' || Array.isArray(screens) || !Object.keys(screens).length
    || !Object.values(screens).every((route) => typeof route === 'string')) {
    throw new Error('screens: missing, or not an object of screen names to routes');
  }
  const surface = {
    name: raw.name,
    dir,
    root,
    tokens: insidePath('tokens', raw.tokens, dir, root),
    rules: insidePath('rules', raw.rules, dir, root),
    screens: { ...screens },
    // The page `pilot look shape` frames in the playground (S5); optional, since `snap` needs none.
    ...(raw.preview !== undefined && { preview: insidePath('preview', raw.preview, dir, root) }),
  };
  const open = raw.open;
  if (open?.kind === 'web') return { ...surface, open: { kind: 'web', page: insidePath('open.page', open.page, dir, root) } };
  if (open?.kind === 'running') {
    if (open.url !== undefined && typeof open.url !== 'string') throw new Error('open.url: not a string');
    return { ...surface, open: { kind: 'running', ...(open.url !== undefined && { url: open.url }) } };
  }
  if (open?.kind === 'command') {
    if (!Array.isArray(open.argv) || !open.argv.length || !open.argv.every((a) => typeof a === 'string' && a !== '')) {
      throw new Error('open.argv: not a non-empty array of strings');
    }
    return { ...surface, open: { kind: 'command', argv: [...open.argv] } };
  }
  throw new Error('open: kind is not web, running or command');
}

/** Where Chromium-family browsers install, per platform; `PILOT_LOOK_BROWSER` names any other. */
function browserCandidates(env, platform) {
  if (platform === 'win32') {
    const roots = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean);
    return roots.flatMap((r) => [
      join(r, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      join(r, 'Chromium', 'Application', 'chrome.exe'),
      join(r, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    ]);
  }
  if (platform === 'darwin') {
    return ['Google Chrome', 'Chromium', 'Microsoft Edge'].map((app) => `/Applications/${app}.app/Contents/MacOS/${app}`);
  }
  return (env.PATH ?? '').split(delimiter).filter(Boolean)
    .flatMap((d) => ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge'].map((b) => join(d, b)));
}

/** The browser `snap` starts: `PILOT_LOOK_BROWSER` when set, else the first installed candidate. */
function findBrowser(env = process.env, platform = hostPlatform()) {
  const named = env.PILOT_LOOK_BROWSER;
  const found = named ? [named].filter((p) => isAbsolute(p) && existsSync(p)) : browserCandidates(env, platform).filter(existsSync);
  if (!found.length) {
    throw new Error(named
      ? `PILOT_LOOK_BROWSER: ${named} is not an absolute path to an existing browser`
      : 'no Chromium-family browser found; set PILOT_LOOK_BROWSER to its absolute path');
  }
  return found[0];
}

/**
 * `text`, with `route` resolved on it, as a URL on this machine. Throws unless it is http or https to
 * 127.0.0.1, localhost or [::1] with no user name, and unless the route stays on the same origin.
 */
export function localUrl(text, route = '') {
  const only = 'only this machine\'s own are taken: http://127.0.0.1, localhost or [::1]';
  let base;
  try {
    base = new URL(text);
  } catch {
    throw new Error(`${text} is not an address; ${only}`);
  }
  // The address itself is left out here, since it may hold a password.
  if (base.username || base.password) throw new Error(`the address holds a user name; ${only}`);
  if (!['http:', 'https:'].includes(base.protocol) || !LOOPBACK.includes(base.hostname)) throw new Error(`${text} is refused; ${only}`);
  let url;
  try {
    url = new URL(route, base);
  } catch {
    throw new Error(`screen route ${route}: not a path on ${base.origin}`);
  }
  if (url.origin !== base.origin || url.username || url.password) throw new Error(`screen route ${route}: leaves ${base.origin}`);
  return url;
}

/** The sign-in page's resolved path; throws unless it is an existing `.html` file on this machine. */
function signInPath(file) {
  // Told from the text first: only looking at a `\\host\share` path already signs in to that host.
  const network = (path) => /^[\\/]{2}/.test(path);
  if (network(file) || network(resolve(file))) throw new Error(`--sign-in: ${file} is a network path; name a file on this machine`);
  if (!existsSync(file)) throw new Error(`--sign-in: ${file} does not exist`);
  const path = realpathSync.native(file);
  if (network(path)) throw new Error(`--sign-in: ${file} leads to a network path; name a file on this machine`);
  if (!path.toLowerCase().endsWith('.html')) throw new Error(`--sign-in: ${file} is not an .html file`);
  return path;
}

/** The HTTP status `url` answers with, following no redirect and using no proxy; rejects when nothing answers in `limitMs`. */
function statusOf(url, limitMs) {
  return new Promise((done, fail) => {
    const request = (url.protocol === 'https:' ? https : http).get(url, { agent: false }, (response) => {
      clearTimeout(timer);
      response.destroy();
      done(response.statusCode);
    });
    const timer = setTimeout(() => request.destroy(new Error(`no answer in ${Math.round(limitMs / 1000)} s`)), limitMs);
    request.on('error', (error) => { clearTimeout(timer); fail(error); });
  });
}

/**
 * Runs `steps` on the browser started from `args`, then closes it. Driven over the debugging pipe, which opens no
 * port. `steps` gets `send`, which resolves to a command's result or `{ refused }`, and `listen`, which names the one
 * reader of events. Resolves like `spawnSync`, to `{ status }` or `{ error }`, the browser stopped at `limitMs`.
 */
async function driveBrowser(browser, args, limitMs, steps, spawnBrowser = spawn) {
  const child = spawnBrowser(browser, [...args, '--remote-debugging-pipe'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], windowsHide: true });
  const ended = new Promise((done) => {
    child.on('error', (error) => done({ error }));
    child.on('exit', (status) => done({ status }));
  });
  let stopped;
  const stop = (error) => { stopped ??= error; child.kill(); };
  const limit = setTimeout(() => stop(Object.assign(new Error('the browser took too long'), { code: 'ETIMEDOUT' })), limitMs);
  const [toBrowser, fromBrowser] = [child.stdio[3], child.stdio[4]];
  // A browser that dies breaks both pipes; `ended` is what reports it.
  toBrowser?.on('error', () => {});
  fromBrowser?.on('error', () => {});
  const waiting = new Map();
  let onEvent = () => {};
  let text = '';
  fromBrowser?.setEncoding('utf8').on('data', (chunk) => {
    const messages = (text + chunk).split('\0');
    text = messages.pop();
    for (const { id, result, error, method, params } of messages.map((m) => JSON.parse(m))) {
      if (method) onEvent(method, params);
      waiting.get(id)?.(error ? { refused: error.message } : result);
      waiting.delete(id);
    }
  });
  let last = 0;
  const send = (method, params = {}, sessionId = undefined) => new Promise((done) => {
    waiting.set(last += 1, done);
    toBrowser.write(`${JSON.stringify({ id: last, method, params, sessionId })}\0`);
  });
  if (child.pid) steps(send, (reader) => { onEvent = reader; }).then(() => send('Browser.close')).catch(stop);
  const result = await ended;
  clearTimeout(limit);
  return stopped ? { error: stopped } : result;
}

/** Opens a tab on `url` and resolves to a `send` that speaks to it. */
async function openTab(send, url) {
  const { targetId } = await send('Target.createTarget', { url });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  return (method, params) => send(method, params, sessionId);
}

/**
 * Opens `page` in the browser started from `args`, waits until it has forwarded off its own file and loaded,
 * then closes the browser so that it saves its cookies: `--screenshot` exits at the file's own load, before the
 * forward, and lost the sign-in 3 times in 5. Resolves as `driveBrowser` does.
 */
async function openSignIn(browser, args, page, limitMs) {
  // The HTTP status of the page the file forwarded to, 0 until one has loaded and its status can be read.
  let answered = 0;
  const result = await driveBrowser(browser, args, limitMs, async (send) => {
    const tab = await openTab(send, page);
    const expression = "location.protocol.startsWith('http') && document.readyState === 'complete'"
      + " ? performance.getEntriesByType('navigation')[0]?.responseStatus : 0";
    for (const until = Date.now() + SIGN_IN_WAIT_MS; !answered && Date.now() < until; await sleep(50)) {
      // Refused while the page changes under it; the next turn asks again.
      answered = (await tab('Runtime.evaluate', { expression })).result?.value ?? 0;
    }
  });
  if (result.error || result.status !== 0) return result;
  if (answered >= 400) return { error: new Error(`the page the sign-in file led to answered ${answered}; no picture was taken`) };
  if (!answered) return { error: new Error(`the sign-in file led to no page that loaded with a readable status in ${SIGN_IN_WAIT_MS / 1000} s; no picture was taken`) };
  return result;
}

/**
 * Photographs `url` to `out` in the browser started from `args`: once SETTLE_MS have passed since its load and no
 * request is open, or when the time runs out. An event stream never ends, so it does not count as open. Resolves as
 * `driveBrowser` does; a page still loading at the end is photographed as it is and said on `err`.
 */
async function takePicture(browser, args, url, out, limitMs, { spawnBrowser, err }) {
  const until = Date.now() + limitMs - PICTURE_MS;
  let unfinished = false;
  const result = await driveBrowser(browser, args, limitMs, async (send, listen) => {
    const tab = await openTab(send, 'about:blank');
    // Each open request, with the frame that made it.
    const open = new Map();
    let loadedAt = Infinity;
    let quietSince = 0;
    const close = (id) => { if (open.delete(id)) quietSince = Date.now(); };
    listen((method, { requestId, type, response, frameId }) => {
      if (method === 'Network.requestWillBeSent' && type !== 'EventSource') open.set(requestId, frameId);
      if (method === 'Network.loadingFinished' || method === 'Network.loadingFailed') close(requestId);
      if (method === 'Network.responseReceived' && response.mimeType === 'text/event-stream') close(requestId);
      // A removed frame, or one of another host, which moves to a process of its own, reports no end here.
      if (method === 'Page.frameDetached') for (const [id, frame] of open) if (frame === frameId) close(id);
      if (method === 'Page.loadEventFired') loadedAt = Date.now();
      // An open alert stops the page, its picture included.
      if (method === 'Page.javascriptDialogOpening') tab('Page.handleJavaScriptDialog', { accept: false });
    });
    // The window size alone counts the browser's own bars in, and drew the page at 1264x705.
    const [width, height] = [1280, 800];
    await tab('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 0, mobile: false });
    await tab('Network.enable');
    await tab('Page.enable');
    const { errorText } = await tab('Page.navigate', { url });
    if (errorText) throw new Error(`${url} did not open (${errorText}); no picture was taken`);
    unfinished = true;
    while (unfinished && Date.now() < until) {
      await sleep(50);
      // After a stall of this process the events that came meanwhile are still unread: the short sleep lets them in
      // before the page is judged as it was at `now`.
      const now = Date.now();
      await sleep(1);
      unfinished = now - loadedAt < SETTLE_MS || open.size > 0 || now - quietSince < QUIET_MS;
    }
    const { data, refused } = await tab('Page.captureScreenshot', { format: 'png' });
    if (!data) throw new Error(`the browser took no picture (${refused})`);
    writeFileSync(out, Buffer.from(data, 'base64'));
  }, spawnBrowser);
  if (unfinished && result.status === 0) {
    err.write(`pilot look: the time ran out before ${url} was seen to finish loading, so ${out} can lack what came later; look at it\n`);
  }
  return result;
}

/** Runs `use` on a new throwaway browser profile and deletes it after, saying on `err` when it cannot. */
async function withProfile(err, use) {
  const profile = mkdtempSync(join(tmpdir(), 'pilot-look-'));
  try {
    return await use(profile);
  } finally {
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch (error) {
      err.write(`pilot look: the browser profile ${profile} is still there (${error.code}); delete it, since it can hold a sign-in\n`);
    }
  }
}

/**
 * The argv of one headless browser. No request leaves the machine: each goes to a
 * closed loopback proxy, no name resolves, and WebRTC takes no direct UDP path. `last` is what differs, the page included.
 */
function browserArgs({ profile, mode, bypass = '', resolve: names = '', size = '1280,800', last }) {
  return [
    '--headless',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    `--user-data-dir=${profile}`,
    '--proxy-server=127.0.0.1:9',
    `--proxy-bypass-list=<-loopback>${bypass}`,
    `--host-resolver-rules=MAP * ~NOTFOUND${names}`,
    '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
    `--window-size=${size}`,
    // Both modes are set, since a headless browser otherwise takes the system theme (0 dark, 1 light).
    ...(mode === 'dark' ? ['--force-dark-mode', '--blink-settings=preferredColorScheme=0'] : ['--blink-settings=preferredColorScheme=1']),
    ...last,
  ];
}

/** The web adapter: one headless browser on the page file at `route`. */
function snapWeb({ surface, route, mode, out, spawn, err }) {
  if (route !== '' && !route.startsWith('#') && !route.startsWith('?')) {
    throw new Error(`screen route ${route}: a web route is a query (?…) or a fragment (#…) on the page`);
  }
  const browser = findBrowser();
  // The fixture reads its token file from file://; only this throwaway profile is allowed to.
  const last = ['--allow-file-access-from-files', '--virtual-time-budget=5000', `--screenshot=${out}`, `${pathToFileURL(surface.open.page).href}${route}`];
  return withProfile(err, (profile) => spawn(browser, browserArgs({ profile, mode, last }), { stdio: 'ignore', timeout: 60_000, windowsHide: true }));
}

/**
 * The running adapter: one headless browser on a page this machine serves, after the sign-in file, when
 * there is one, was opened in the same profile. With a sign-in only the connection is checked, since the
 * page refuses until then. `--virtual-time-budget` never ends on a page with an open event stream, and
 * `--timeout` only bounds the load: its picture lacked all that the page fetched after.
 */
async function snapRunning({ surface, route, mode, out, err, at, signIn, openFirst, spawnBrowser }) {
  const address = at ?? surface.open.url;
  if (address === undefined) throw new Error('no address: pass --at <url>, or set open.url in the surface.json');
  const url = localUrl(address, route);
  const signInFile = signIn === undefined ? null : signInPath(signIn);
  const browser = findBrowser();
  const until = Date.now() + RUNNING_LIMIT_MS;
  const left = () => Math.max(1, until - Date.now());
  let answered;
  try {
    answered = await statusOf(url, left());
  } catch (error) {
    return { error: new Error(`${url.origin} did not answer (${error.code ?? error.message}); start the app, then run this again`) };
  }
  if (!signInFile && answered >= 400) return { error: new Error(`${url.href} answered ${answered}; no picture was taken`) };
  return withProfile(err, async (profile) => {
    const args = (last) => browserArgs({
      profile,
      mode,
      bypass: LOOPBACK.map((host) => `;${host}`).join(''),
      // A resolver rule names an IPv6 address bare, where the bypass list wants its brackets.
      resolve: LOOPBACK.map((host) => `, EXCLUDE ${host.replace(/[[\]]/g, '')}`).join(''),
      last,
    });
    if (signInFile) {
      const signedIn = await openFirst(browser, args([]), pathToFileURL(signInFile).href, left());
      if (signedIn.error || signedIn.status !== 0) return signedIn;
    }
    return takePicture(browser, args([]), url.href, out, left(), { spawnBrowser, err });
  });
}

/** The command adapter: the argv template with `{route}`, `{mode}` and `{out}` replaced, run with no shell. */
function snapCommand({ surface, route, mode, out, spawn }) {
  const values = { route, mode, out };
  const [command, ...args] = surface.open.argv.map((a) => a.replace(/\{(route|mode|out)\}/g, (_, key) => values[key]));
  return spawn(command, args, { cwd: surface.dir, stdio: 'inherit', timeout: 300_000, windowsHide: true });
}

const ADAPTERS = { web: snapWeb, running: snapRunning, command: snapCommand };

/** Why the picture at `out` is refused, or null; a PNG shape that cannot be checked is only said on `err`. */
function emptyPicture(out, err) {
  let share;
  try {
    share = drawnShare(out);
  } catch (error) {
    return error.message;
  }
  if (share === null) {
    err.write(`pilot look: ${out} was not checked for an empty page, since its kind of PNG cannot be read; look at it\n`);
    return null;
  }
  if (share >= MIN_DRAWN) return null;
  return `the page did not draw: ${(share * 100).toFixed(2)}% of the picture holds anything, under ${MIN_DRAWN * 100}%; check the address and the sign-in file`;
}

/**
 * Captures `screen` of `surface` in `mode` to `out`. Rejects, starting nothing, on a bad screen, mode,
 * address or sign-in file. Otherwise `status` is 0 with a drawn picture at `out`, or not 0 with none
 * there and the reason on `err`. `at` overrides a running surface's address; `signIn` is a local page
 * opened first.
 */
export async function snap(surface, screen, mode, out, { at, signIn, spawn = spawnSync, openFirst = openSignIn, spawnBrowser, err = process.stderr } = {}) {
  if (!Object.hasOwn(surface.screens, screen)) {
    throw new Error(`no screen ${screen}; this surface has ${Object.keys(surface.screens).join(', ')}`);
  }
  if (!MODES.includes(mode)) throw new Error(`no mode ${mode}; use light or dark`);
  if (surface.open.kind !== 'running' && (at !== undefined || signIn !== undefined)) {
    throw new Error(`--at and --sign-in are for a running page; this surface is opened by ${surface.open.kind}`);
  }
  const target = resolve(out);
  // An earlier capture left at `out` would pass for this one when the process writes nothing.
  rmSync(target, { force: true });
  return checked(await ADAPTERS[surface.open.kind]({ surface, route: surface.screens[screen], mode, out: target, spawn, err, at, signIn, openFirst, spawnBrowser }), target, err);
}

/** The `{ status, out }` of a capture that ended with `result`: 0 with a drawn picture at `target`, or not 0 with none there and the reason on `err`. */
function checked(result, target, err) {
  const refuse = (reason, status = 1) => {
    rmSync(target, { force: true });
    err.write(`pilot look: ${reason}\n`);
    return { status, out: target };
  };
  if (result.error?.code === 'ETIMEDOUT') return refuse('the capture took too long and was stopped; run it again');
  if (result.error) return refuse(result.error.message);
  if (result.status !== 0) return refuse(`the capture exited ${result.status}`, result.status ?? 1);
  if (!existsSync(target)) return refuse(`the capture wrote no ${target}`);
  const reason = emptyPicture(target, err);
  return reason ? refuse(reason) : { status: 0, out: target };
}

/** The pictures' widths at the one height they share, within `pixels` in all, and the window that holds them. */
function pairLayout(sizes, pixels) {
  const heights = sizes.map(({ height }) => height);
  // The shortest one's height, so none is enlarged, unless that is under PAIR_HEIGHT and another is taller.
  const shared = Math.min(Math.max(...heights), Math.max(Math.min(...heights), PAIR_HEIGHT));
  const across = sizes.reduce((sum, { width, height }) => sum + width / height, 0);
  const height = Math.max(1, Math.floor(Math.min(shared, Math.sqrt(pixels / across))));
  const widths = sizes.map((size) => Math.max(1, Math.round((size.width * height) / size.height)));
  const grown = Math.max(1, height / PAIR_HEIGHT);
  const [label, gap] = [Math.round(LABEL * grown), Math.round(GAP * grown)];
  return { widths, height, label, gap, window: [widths.reduce((sum, width) => sum + width + gap, gap), label + height + gap] };
}

/** Each picture's file name, with its folder in front when two share a name, as a build's and its reference's captures do. */
function pairNames(files) {
  const names = files.map((file) => basename(file));
  return names.map((name, i) => (names.indexOf(name) === names.lastIndexOf(name) ? name : `${basename(dirname(files[i]))}/${name}`));
}

/** The page `pair` photographs: each picture under its label, on a grey that both a light and a dark screen stand out from. */
function pairPage(files, sizes, { widths, height, label, gap }) {
  const names = pairNames(files);
  const figures = files.map((file, i) => `<figure style="width:${widths[i]}px"><figcaption><b>${escapeHtml(names[i])}</b> ${sizes[i].width}×${sizes[i].height}</figcaption>`
    + `<img src="${escapeHtml(pathToFileURL(file).href)}" width="${widths[i]}" height="${height}" decoding="sync"></figure>`);
  return `<!doctype html><meta charset="utf-8"><style>
body{margin:0;padding:0 0 0 ${gap}px;display:flex;background:#5a5a5a;color:#fff;font:${gap}px/1.25 system-ui,sans-serif}
figure{margin:0 ${gap}px 0 0;flex:none}
figcaption{box-sizing:border-box;height:${label}px;padding:.5em 0;display:flex;flex-wrap:wrap;gap:0 .75em;align-content:center;overflow:hidden;overflow-wrap:anywhere}
img{display:block}
</style>${figures.join('')}`;
}

/** Why `files` cannot be joined into `target`, or null. A damaged PNG is refused here, since a browser would draw it as a gap. */
function pairRefusal(files, target) {
  if (files.length < 2 || files.length > 4) return `pair takes 2 to 4 PNGs, not ${files.length}${files.length ? `: ${files.join(', ')}` : ''}`;
  try {
    files.forEach(drawnShare);
  } catch (error) {
    return `${error.code === 'ENOENT' ? `${error.path}: no such file` : error.message}; pair takes 2 to 4 PNGs`;
  }
  // The picture at `target` is deleted first, which must never be one of those handed in.
  const same = existsSync(target) && files.find((file) => realpathSync.native(file) === realpathSync.native(target));
  return same ? `--out: ${same} is one of the pictures; name another file` : null;
}

/**
 * Joins 2 to 4 PNGs side by side, in the order given, into the one PNG `out`: all at one height, each
 * under its file name and its own size. `status` is 0 with the picture at `out`, or 1 with the reason on `err`.
 */
export async function pair(images, out, { spawn = spawnSync, err = process.stderr } = {}) {
  const files = images.map((image) => resolve(image));
  const target = resolve(out);
  const refusal = pairRefusal(files, target);
  if (refusal) {
    err.write(`pilot look: ${refusal}\n`);
    return { status: 1, out: target };
  }
  const sizes = files.map(pngSize);
  const browser = findBrowser();
  for (let pixels = PAIR_PIXELS; ;) {
    // Before each draw: one that writes nothing must not pass off the picture before it as its own.
    rmSync(target, { force: true });
    const layout = pairLayout(sizes, pixels);
    const result = checked(await withProfile(err, (profile) => {
      const page = join(profile, 'pair.html');
      writeFileSync(page, pairPage(files, sizes, layout));
      const last = [`--screenshot=${target}`, pathToFileURL(page).href];
      return spawn(browser, browserArgs({ profile, mode: 'light', size: layout.window.join(), last }), { stdio: 'ignore', timeout: 60_000, windowsHide: true });
    }), target, err);
    if (result.status !== 0) return result;
    const bytes = statSync(target).size;
    if (bytes <= PAIR_BYTES) return result;
    // Too large a file to attach: drawn again, smaller by as much as it was over and a tenth more.
    pixels = layout.height * layout.widths.reduce((sum, width) => sum + width) * (PAIR_BYTES / bytes) * 0.9;
  }
}

/** The playground page's URL with `surface`'s preview page as its `?preview=`; throws when the surface names none. */
export function shapeUrl(surface) {
  if (!surface.preview) throw new Error('preview: missing; name the page the playground frames, relative to the surface.json');
  const page = pathToFileURL(join(PLAYGROUND, 'index.html')).href;
  return `${page}?preview=${encodeURIComponent(pathToFileURL(surface.preview).href)}`;
}

/**
 * `pilot look shape`: the playground opened on `surface`'s preview in a Chromium-family browser,
 * started from an argv with no shell and left running. The URL goes as one argv element, since a
 * file URL handed to the system's default handler loses its query. `windowsHide` hides only a
 * console: the browser's own window still shows, as `deck/open.mjs`'s opener does.
 */
function shape(surface, spawnBrowser = spawn) {
  const url = shapeUrl(surface);
  const child = spawnBrowser(findBrowser(), [url], { detached: true, stdio: 'ignore', windowsHide: true });
  return { url, child };
}

/**
 * `pilot look snap <surface.json> <screen> [--mode m] [--out f] [--at url] [--sign-in f]`: a promise of 0 with the PNG written, 1 failed, 2 bad args.
 * `pilot look pair <png> <png> [<png>] [<png>] [--out f]`: a promise of 0 with the joined PNG's path printed, 1 refused or failed, 2 bad args.
 * `pilot look shape <surface.json>`: 0 with the browser started and the token file to import printed, 1 failed, 2 bad args.
 * `pilot look apply <export.json> <surface.json>`: 0 with the changed paths printed, 1 refused or failed, 2 bad args.
 */
export function look(argv, { spawn = spawnSync, spawnBrowser, out: stdout = process.stdout, err: stderr = process.stderr } = {}) {
  if (argv[0] === 'shape') {
    const [, file, ...extra] = argv;
    if (!file || file.startsWith('-') || extra.length) {
      stderr.write(USAGE);
      return 2;
    }
    try {
      const surface = readSurface(file);
      const { url, child } = shape(surface, spawnBrowser);
      // A browser that fails after it starts is past this call; say so rather than lose it.
      child.on('error', (error) => { stderr.write(`pilot look: the browser did not start: ${error.message}\n`); process.exitCode = 1; });
      child.unref();
      stdout.write(`${url}\nimport ${surface.tokens} in the page\n`);
      return 0;
    } catch (error) {
      stderr.write(`pilot look: ${error.message}\n`);
      return 1;
    }
  }
  if (argv[0] === 'apply') {
    const [, exportFile, file, ...extra] = argv;
    if (!exportFile || !file || exportFile.startsWith('-') || file.startsWith('-') || extra.length) {
      stderr.write(USAGE);
      return 2;
    }
    try {
      const { changed, refused } = apply(exportFile, readSurface(file));
      if (refused.length) {
        stderr.write(`pilot look: the export is refused and nothing was written:\n${refused.map((r) => `  ${r.replace(/[\x00-\x1f\x7f]/g, '?')}\n`).join('')}`);
        return 1;
      }
      stdout.write(changed.map((p) => `${p}\n`).join(''));
      return 0;
    } catch (error) {
      stderr.write(`pilot look: ${error.message}\n`);
      return 1;
    }
  }
  if (argv[0] === 'pair') {
    const images = argv.slice(1);
    const at = images.indexOf('--out');
    const [, out = 'pair.png'] = at === -1 ? [] : images.splice(at, 2);
    if ((at !== -1 && argv[at + 2] === undefined) || [out, ...images].some((arg) => arg.startsWith('-'))) {
      stderr.write(USAGE);
      return 2;
    }
    return printPicture(() => pair(images, out, { spawn, err: stderr }), { stdout, stderr });
  }
  const [verb, file, screen, ...rest] = argv;
  const flags = { '--mode': 'light', '--out': undefined, '--at': undefined, '--sign-in': undefined };
  for (let i = 0; i < rest.length; i += 2) {
    if (!Object.hasOwn(flags, rest[i]) || rest[i + 1] === undefined) {
      stderr.write(USAGE);
      return 2;
    }
    flags[rest[i]] = rest[i + 1];
  }
  if (verb !== 'snap' || !file || !screen || file.startsWith('-') || screen.startsWith('-') || !MODES.includes(flags['--mode'])) {
    stderr.write(USAGE);
    return 2;
  }
  const options = { at: flags['--at'], signIn: flags['--sign-in'], spawn, spawnBrowser, err: stderr };
  const mode = flags['--mode'];
  return printPicture(() => snap(readSurface(file), screen, mode, flags['--out'] ?? `${screen}-${mode}.png`, options), { stdout, stderr });
}

/** The exit code of `take`, with its picture's path on `stdout` or the reason there is none on `stderr`. */
async function printPicture(take, { stdout, stderr }) {
  try {
    const { status, out } = await take();
    if (status !== 0) return 1;
    stdout.write(`${out}\n`);
    return 0;
  } catch (error) {
    stderr.write(`pilot look: ${error.message}\n`);
    return 1;
  }
}
