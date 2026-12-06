import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

export async function testStudentDirectoryInChrome(base, token) {
  const root = fileURLToPath(new URL('../../frontend/', import.meta.url));
  const require = createRequire(path.join(root, 'package.json'));
  const { build } = await import(pathToFileURL(require.resolve('vite')).href);
  const bundle = await build({ root, configFile: false, envDir: false, logLevel: 'silent',
    define: { 'import.meta.env.VITE_API_URL': JSON.stringify('/fixture'), 'process.env.NODE_ENV': '"production"' },
    build: { write: false, rolldownOptions: { input: path.join(root, 'test/tpoStudents.browser.tsx') } } });
  const js = bundle.output.find(f => f.type === 'chunk' && f.isEntry).code;
  const css = bundle.output.filter(f => f.type === 'asset' && f.fileName.endsWith('.css')).map(f => f.source).join('\n');
  const done = Promise.withResolvers();
  const server = http.createServer(async (req, res) => {
    if (req.url.startsWith('/fixture/tpo/')) {
      const upstream = http.request(base + req.url.slice('/fixture'.length), {
        method: req.method, headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }
      }, reply => { res.writeHead(reply.statusCode, { 'content-type': 'application/json', 'cache-control': 'no-store' }); reply.pipe(res); });
      upstream.on('error', err => { res.writeHead(502).end(); done.reject(err); }); req.pipe(upstream);
    } else if (req.url === '/done') {
      let report = ''; for await (const chunk of req) report += chunk;
      res.end(); done.resolve(report);
    } else if (req.url === '/app.js') res.writeHead(200, { 'content-type': 'text/javascript' }).end(js);
    else if (req.url === '/app.css') res.writeHead(200, { 'content-type': 'text/css' }).end(css);
    else res.writeHead(200, { 'content-type': 'text/html' }).end('<link rel="stylesheet" href="/app.css"><main id="root"></main><script>window.onerror=m=>navigator.sendBeacon("/done","FAIL "+m)</script><script type="module" src="/app.js"></script>');
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const tmp = await realpath(os.tmpdir()), profile = await mkdtemp(path.join(tmp, 'placex-tpo-test-'));
  const exe = process.env.CHROME_BIN || (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : 'google-chrome');
  let browser, timer;
  try {
    browser = spawn(exe, ['--headless=new','--disable-gpu','--disable-background-networking','--no-first-run','--no-default-browser-check',
      '--user-data-dir=' + profile, 'http://127.0.0.1:' + server.address().port + '/tpo/students'], { stdio: 'ignore', windowsHide: true });
    browser.once('error', done.reject); browser.once('exit', code => done.reject(Error('Chrome exited ' + code)));
    timer = setTimeout(() => done.reject(Error('Chrome workflow timed out')), 45_000);
    assert.equal(await done.promise, 'PASS');
  } finally {
    clearTimeout(timer);
    if (browser?.pid && browser.exitCode === null) { const exited = once(browser, 'exit'); browser.kill(); await exited; }
    server.closeAllConnections(); server.close();
    const actual = await realpath(profile);
    if (path.dirname(actual) === tmp && path.basename(actual).startsWith('placex-tpo-test-')) await rm(actual, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
