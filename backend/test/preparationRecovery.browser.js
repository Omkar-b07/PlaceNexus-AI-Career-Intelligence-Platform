import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

// Exercise the mounted student routes using the session test's isolated Mongo driver.
export async function runRecoveryBrowser({ base, token, advanceClock }) {
  const root = fileURLToPath(new URL('../../frontend/', import.meta.url));
  const require = createRequire(path.join(root, 'package.json'));
  const { build } = await import(pathToFileURL(require.resolve('vite')).href);
  const bundle = await build({ root, envDir: false, configFile: false, logLevel: 'silent',
    define: { 'import.meta.env.VITE_API_URL': JSON.stringify('/fixture'), 'process.env.NODE_ENV': '"production"' },
    esbuild: { jsx: 'automatic' }, build: { write: false, rolldownOptions: { input: path.join(root, 'test/preparationRecovery.browser.tsx') } } });
  const js = bundle.output.find(file => file.type === 'chunk' && file.isEntry).code;
  const done = Promise.withResolvers();
  const server = http.createServer(async (req, res) => {
    if (req.url.startsWith('/fixture/api/')) {
      const upstream = http.request(base + req.url.slice('/fixture/api'.length), {
        method: req.method, headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }
      }, reply => { res.writeHead(reply.statusCode, { 'content-type': 'application/json', 'cache-control': 'no-store' }); reply.pipe(res); });
      upstream.on('error', error => { res.writeHead(502).end(); done.reject(error); });
      req.pipe(upstream);
    } else if (req.url === '/advance' || req.url === '/expire') {
      advanceClock(req.url === '/expire'); res.end();
    } else if (req.url === '/done') {
      let message = '';
      for await (const chunk of req) message += chunk;
      res.end(); done.resolve(message);
    } else if (req.url === '/app.js') {
      res.writeHead(200, { 'content-type': 'text/javascript' }); res.end(js);
    } else {
      res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' });
      res.end('<main id="root"></main><script>window.onerror=m=>navigator.sendBeacon("/done","FAIL "+m)</script><script type="module" src="/app.js"></script>');
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const tmp = await realpath(os.tmpdir());
  const profile = await mkdtemp(path.join(tmp, 'placex-prep-recovery-'));
  const executable = process.env.CHROME_BIN || (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : 'google-chrome');
  let timer, browser;
  try {
    browser = spawn(executable, ['--headless=new', '--disable-gpu', '--no-first-run', '--disable-background-networking',
      '--disable-sync', '--no-default-browser-check', '--user-data-dir=' + profile, 'http://127.0.0.1:' + server.address().port], { stdio: 'ignore', windowsHide: true });
    browser.once('error', done.reject);
    browser.once('exit', code => done.reject(new Error('Chrome exited with code ' + code)));
    timer = setTimeout(() => done.reject(new Error('Chrome recovery test timed out')), 45_000);
    assert.equal(await done.promise, 'PASS');
  } finally {
    clearTimeout(timer);
    if (browser?.pid && browser.exitCode === null) {
      const stopped = once(browser, 'exit'); browser.kill(); await stopped;
    }
    server.closeAllConnections(); server.close();
    const actual = await realpath(profile);
    if (path.dirname(actual) === tmp && path.basename(actual).startsWith('placex-prep-recovery-')) {
      await rm(actual, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  }
}
