import { spawn } from 'node:child_process';
import { mkdir, rename } from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { chromium } from 'playwright';
import { attacks, happyPath } from './attacks.js';

const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer().once('error', reject);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

// Every attack gets a new server process, so nothing leaks between them.
async function startApp(dir) {
  const port = await freePort();
  // Submissions are untrusted: pass only what Node needs, never API keys.
  const env = { PATH: process.env.PATH, PORT: String(port) };
  const child = spawn(process.execPath, ['server.js'], { cwd: dir, env, stdio: ['ignore', 'ignore', 'pipe'] });
  let log = '';
  child.stderr.on('data', (d) => { log = (log + d).slice(-2000); });
  const baseURL = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error(`App exited on startup: ${log.trim()}`);
    try { await fetch(`${baseURL}/login`); return { baseURL, stop: () => child.kill('SIGKILL') }; }
    catch { await new Promise((r) => setTimeout(r, 50)); }
  }
  child.kill('SIGKILL');
  throw new Error('App did not start within 5 seconds');
}

const caption = ([title, detail, ok]) => {
  const d = document.createElement('div');
  d.style.cssText = `position:fixed;left:0;right:0;bottom:0;padding:16px 20px;font:600 17px system-ui;color:#fff;z-index:99999;background:${ok ? '#17693a' : '#a61b1b'}`;
  d.textContent = `${title}: ${ok ? 'SURVIVED' : 'BROKE'}. ${detail}`;
  document.body.append(d);
};

async function runOne(browser, dir, fn, clip, title) {
  const app = await startApp(dir);
  const size = { width: 480, height: 620 };
  const open = async () => {
    const ctx = await browser.newContext({ baseURL: app.baseURL, viewport: size, ...(clip && { recordVideo: { dir: path.dirname(clip), size } }) });
    ctx.setDefaultTimeout(8000);
    return ctx.newPage();
  };
  const pages = [];
  const newUser = async () => { const p = await open(); pages.push(p); return p; };
  try {
    const page = await newUser();
    const result = (await fn({ page, newUser })) || {};
    const shown = result.show || page;
    if (clip) {
      await shown.evaluate(caption, [title, result.detail, result.survived]);
      await shown.waitForTimeout(2000);
      const video = shown.video();
      await Promise.all(pages.map((p) => p.context().close()));
      await rename(await video.path(), clip);
    }
    return { survived: result.survived, detail: result.detail };
  } finally {
    await Promise.all(pages.map((p) => p.context().close().catch(() => {})));
    app.stop();
  }
}

export async function runApp(dir, { clips, only, onResult = () => {} } = {}) {
  const browser = await chromium.launch();
  if (clips) await mkdir(clips, { recursive: true });
  try {
    try { await runOne(browser, dir, happyPath); }
    catch (e) { return { qualified: false, reason: e.message.split('\n')[0], results: [] }; }
    const results = [];
    for (const a of attacks.filter((x) => !only || only === x.id)) {
      let r;
      try { r = await runOne(browser, dir, a.run, clips && path.join(clips, `${a.id}.webm`), a.title); }
      catch (e) { r = { survived: null, detail: `Could not finish: ${e.message.split('\n')[0]}` }; }
      results.push({ id: a.id, title: a.title, ...r });
      onResult(results.at(-1));
    }
    return { qualified: true, score: results.filter((r) => r.survived).length, outOf: results.length, results };
  } finally { await browser.close(); }
}
