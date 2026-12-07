#!/usr/bin/env node
// Times how long `next dev` takes to serve the first request of each page,
// starting from a cold Turbopack dev cache. The first request of a route is
// when the dev server compiles it, so this shows the per-route compile cost.
//
// Usage (from frontend/my-app, with no dev server running):
//   node scripts/measure-dev-compile.mjs [--port 3100] [url ...]

import { spawn, execSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import path from 'node:path';

const DEFAULT_URLS = [
  '/image',
  '/image/create',
  '/image/face-swap',
  '/image/multiple-angle',
  '/image/upscale',
  '/image/edit',
  '/image/chat',
  '/image/character',
  '/image/train',
  '/video',
  '/video/text-to-video',
  '/video/image-to-video',
  '/video/elements-to-video',
  '/video/video-to-video',
];

const args = process.argv.slice(2);
let port = 3100;
const urls = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--port') port = Number(args[++i]);
  else urls.push(args[i]);
}
if (urls.length === 0) urls.push(...DEFAULT_URLS);

const base = `http://localhost:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

rmSync(path.join('.next', 'dev'), { recursive: true, force: true });

const isWin = process.platform === 'win32';
const server = spawn(
  process.execPath,
  ['node_modules/next/dist/bin/next', 'dev', '--turbopack', '-p', String(port)],
  { stdio: ['ignore', 'pipe', 'pipe'], detached: !isWin },
);
let serverLog = '';
server.stdout.on('data', (d) => { serverLog += d; });
server.stderr.on('data', (d) => { serverLog += d; });

function stopServer() {
  try {
    if (isWin) execSync(`taskkill /pid ${server.pid} /T /F`, { stdio: 'ignore' });
    else process.kill(-server.pid, 'SIGKILL');
  } catch {
    // already gone
  }
}

async function waitForServer(timeoutMs) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      // HEAD on a path no page owns: proves the server answers without
      // compiling any of the routes we are about to time.
      await fetch(`${base}/__measure_ready__`, { method: 'HEAD', redirect: 'manual' });
      return;
    } catch {
      await sleep(500);
    }
  }
  throw new Error(`dev server did not answer within ${timeoutMs / 1000}s\n${serverLog}`);
}

try {
  await waitForServer(180_000);
  let total = 0;
  for (const url of urls) {
    const t0 = performance.now();
    const res = await fetch(base + url, { redirect: 'manual' });
    await res.arrayBuffer();
    const secs = (performance.now() - t0) / 1000;
    total += secs;
    console.log(`${res.status} ${secs.toFixed(2)}s ${url}`);
  }
  console.log(`total ${total.toFixed(2)}s for ${urls.length} URLs`);
} finally {
  stopServer();
}
