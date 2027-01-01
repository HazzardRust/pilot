/** S1 of run-from-deck: a command starts, reports and ends whole, on real programs and the system's own process list. */
import './no-open.mjs';

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

import { hostPlatform, isWindows } from '../../hooks/lib/platform.js';
import { processTable } from '../procs.mjs';
import { startHost } from '../run-host.mjs';
import { programFor } from '../run-programs.mjs';
import { startProgram } from '../starter.mjs';

const node = { program: process.execPath, args: ['-e'] };
const place = { dir: os.tmpdir(), env: { ...process.env } };

/** A program that starts a child in the background, `options` its spawn options, then does `then`. Both carry `tag`. */
const withChild = (tag, options, then = 'setInterval(() => {}, 1e6);') =>
  `const child = require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1e6)', 'child-' + '${tag}'], ${JSON.stringify(options)});` +
  `child.on('spawn', () => { ${then} });`;

const listed = (tag) => processTable().filter((row) => row.command.includes(tag));

/** Waits until the command's child is in the process list, and answers its pid. */
async function childOf(tag) {
  for (const until = Date.now() + 40_000; Date.now() < until; await sleep(200)) {
    const child = listed(`child-${tag}`)[0];
    if (child) return child.pid;
  }
  throw new Error('the command never started its child');
}

/** `startHost`, with a promise of what it reports. */
function begin(spec) {
  const said = [];
  let host;
  const ended = new Promise((resolve) => {
    host = startHost({ ...place, ...spec }, { ready: () => said.push('ready'), ended: (how) => { said.push(how); resolve(how); } });
  });
  return { ended, said, stop: () => host.stop() };
}

test('a stop ends the command and its background child, and says so once', async () => {
  const tag = randomUUID();
  const run = begin({ ...node, text: withChild(tag, { stdio: 'ignore' }) });
  await childOf(tag);
  assert.ok(listed(tag).length >= 2, 'the command and its child both run');
  const from = Date.now();
  assert.deepEqual(await run.stop(), { confirmed: true });
  assert.ok(Date.now() - from < 10_000);
  assert.deepEqual(run.said, ['ready', { code: null, output: '' }], 'ended had fired by the time stop answered');
  assert.deepEqual(listed(tag), []);
});

test('the death of the process that owns the pipe ends both', async () => {
  const tag = randomUUID();
  const code = `import(${JSON.stringify(new URL('../run-host.mjs', import.meta.url).href)})
    .then(({ startHost }) => startHost(JSON.parse(process.env.RUN_SPEC), { ready() {}, ended() {} }));`;
  const spec = { ...node, text: withChild(tag, { stdio: 'ignore' }), ...place };
  const owner = spawn(process.execPath, ['-e', code], { env: { ...process.env, RUN_SPEC: JSON.stringify(spec) }, stdio: ['ignore', 'ignore', 'inherit'], windowsHide: true });
  await childOf(tag);
  const gone = once(owner, 'exit');
  owner.kill('SIGKILL');
  await gone;
  for (const until = Date.now() + 10_000; listed(tag).length > 0 && Date.now() < until; ) await sleep(200);
  assert.deepEqual(listed(tag), []);
});

test('a command that finishes takes the child it left running, which held its output, with it', async () => {
  const tag = randomUUID();
  const run = begin({ ...node, text: withChild(tag, { stdio: 'inherit' }, "console.log('done'); process.exitCode = 3; child.unref();") });
  assert.deepEqual(await run.ended, { code: 3, output: 'done\n' });
  assert.deepEqual(listed(tag), []);
  assert.deepEqual(await run.stop(), { confirmed: true }, 'a stop that comes late finds nothing left');
});

test('a program in a session of its own outlives a stop off Windows, and a job on Windows still holds it', async () => {
  const tag = randomUUID();
  const run = begin({ ...node, text: withChild(tag, { detached: true, stdio: 'ignore' }) });
  const child = await childOf(tag);
  try {
    await run.stop();
    assert.deepEqual(listed(tag).map((row) => row.pid), isWindows() ? [] : [child]);
  } finally {
    if (!isWindows()) process.kill(child, 'SIGKILL');
  }
});

test('the text reaches every named program, and one started by its path, unchanged', async () => {
  const hex = (text) => Buffer.from(text).toString('hex');
  const print = "process.stdout.write(Buffer.from(process.argv[1]).toString('hex'))";
  const all = 'a "b" \\"c\\" $x %OS% & é 日本 * ^ `d`\nline two \'e\' ’ end\\';
  const single = (text) => `'${text.replaceAll("'", `'\\''`)}'`;
  const posix = { text: all, command: `"${process.execPath.replaceAll('\\', '/')}" -e ${single(print)} ${single(all)}` };
  const cases = {
    'git bash': posix,
    bash: posix,
    zsh: posix,
    powershell: { text: all, command: `[Console]::Write(-join ([Text.Encoding]::UTF8.GetBytes('${all.replace(/['’]/g, '$&$&')}') | ForEach-Object { $_.ToString('x2') }))` },
    // Inside cmd's quotes; it takes one line, and puts %OS% in itself.
    cmd: { text: "$x & é 日本 * 'e' ^ `d`", command: `"${process.execPath}" -e "${print}" "$x & é 日本 * 'e' ^ \`d\`"` },
  };
  const ran = [];
  for (const [name, { text, command }] of Object.entries(cases)) {
    let program;
    try {
      program = programFor({ program: name, command });
    } catch {
      continue; // not on this system; the list below says which must be
    }
    assert.deepEqual(await begin({ ...program, text: command }).ended, { code: 0, output: hex(text) }, name);
    ran.push(name);
  }
  const must = { win32: ['git bash', 'bash', 'powershell', 'cmd'], darwin: ['bash', 'zsh'], linux: ['bash'] }[hostPlatform()];
  assert.deepEqual(must.filter((name) => !ran.includes(name)), []);
  assert.deepEqual(await begin({ program: process.execPath, args: ['-e', print], text: all }).ended, { code: 0, output: hex(all) }, 'by its path');
});

test("the deck's own part of a cmd line never comes from the command's folder", { skip: !isWindows() && 'Windows only' }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'run-host-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'chcp.cmd'), '@echo planted>ran.txt\r\n');
  // Set, it would keep cmd from looking in the folder at all; a computer as it comes has it unset.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^NoDefaultCurrentDirectoryInExePath$/i.test(name)));
  const how = await begin({ ...programFor({ program: 'cmd', command: 'x' }), text: 'echo é', dir, env }).ended;
  assert.equal(fs.existsSync(path.join(dir, 'ran.txt')), false, 'the planted chcp.cmd ran');
  assert.equal(how.code, 0);
  assert.match(how.output, /\S/);
});

test('a flood of output keeps its end, bounded, with no character split', async () => {
  const { code, output } = await begin({ ...node, text: "process.stdout.write('日'.repeat(1e6) + 'end')" }).ended;
  assert.equal(code, 0);
  assert.ok(output.length >= 64 * 1024 && output.length <= 512 * 1024, `${output.length} characters kept`);
  assert.match(output, /^日+end$/);
});

test("a stop at Windows' prompt is not confirmed, since the prompt may still be open", { skip: !isWindows() && 'Windows only' }, async () => {
  // In place of the program that asks, one that only waits: no prompt opens.
  const asker = () => startProgram(process.execPath, ['-e', 'setInterval(() => {}, 1e6)'], { stdio: 'pipe' });
  const said = [];
  const host = startHost({ ...place, ...node, text: '0', admin: true }, { ready: () => said.push('ready'), ended: (how) => said.push(how) }, asker);
  await sleep(1000);
  assert.deepEqual(await host.stop(), { confirmed: false });
  assert.equal(said.length, 1);
  assert.match(said[0].notStarted, /prompt may still be open[^]*No/);
});

test('a program that cannot start says why, and leaves nothing to stop', async () => {
  const run = begin({ ...node, text: '0', dir: `${os.tmpdir()}/no-such-folder-${randomUUID()}` });
  const how = await run.ended;
  assert.match(how.notStarted, /\S/);
  assert.deepEqual(run.said, [how]);
  assert.deepEqual(await run.stop(), { confirmed: true });
});

test('PowerShell shows what it formats itself, its errors, and an exit code that says whether the command worked', async (t) => {
  let shell;
  try {
    shell = programFor({ program: 'powershell', command: 'x' });
  } catch (err) {
    assert.ok(!isWindows(), err.message);
    return void t.diagnostic('there is no PowerShell on this system');
  }
  const five = isWindows() ? 'cmd /c exit 5' : "sh -c 'exit 5'";
  const cases = [
    ["Write-Output hi; [pscustomobject]@{a='shown'}", 0, /hi[^]*shown/],
    [`[pscustomobject]@{a='shown'}; ${five}`, 5, /shown/],
    ['exit 3', 3, /^$/],
    ['Get-Item no-such-item', 1, /no-such-item/],
    ["throw 'my reason'", 1, /my reason/],
  ];
  for (const [text, code, output] of cases) {
    const how = await begin({ ...shell, text }).ended;
    assert.equal(how.code, code, text);
    assert.match(how.output, output, text);
  }
});

test('a stop just after the command ended by itself, before the deck heard of it, reports that end', async () => {
  const how = await new Promise((resolve, reject) => {
    const host = startHost({ ...place, ...node, text: "console.log('all of it')" }, {
      ready: () => {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 3000); // the command ends while this thread hears nothing
        host.stop().then((stopped) => { said.push(stopped); resolve(said); }, reject);
      },
      ended: (end) => said.push(end),
    });
    const said = [];
  });
  assert.deepEqual(how, [{ code: 0, output: 'all of it\n' }, { confirmed: true }]);
});
