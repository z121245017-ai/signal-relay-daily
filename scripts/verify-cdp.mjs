#!/usr/bin/env node
/**
 * Headless Chrome CDP Verification for `docs/index.html`.
 * Asserts:
 *  - 0 console errors / uncaught exceptions
 *  - 0 external network requests (strictly self-contained)
 *  - 0 horizontal layout overflow on Desktop (1440x900) & Mobile (390x844)
 *  - Full interactive solve flow + Share Card + EN/ZH toggle + Tutorial + Archive
 */

import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { generateDailyPuzzle, solvePuzzleBFS, formatUtcDate } from '../src/engine/index.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CHROME_BIN = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

function startStaticServer(docsDir) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const cleanUrl = (req.url || '/').split('?')[0];
      const rel = cleanUrl === '/' ? 'index.html' : cleanUrl.replace(/^\/+/, '');
      const filePath = path.join(docsDir, rel);
      if (!filePath.startsWith(docsDir) || !fs.existsSync(filePath)) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(filePath);
      const mime =
        ext === '.html' ? 'text/html; charset=utf-8' : 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': mime });
      res.end(fs.readFileSync(filePath));
    });
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, origin: `http://${server.address().address}:${server.address().port}` });
    });
  });
}

function launchHeadlessChrome(userDataDir) {
  return new Promise((resolve, reject) => {
    const proc = spawn(
      CHROME_BIN,
      [
        '--headless=new',
        '--disable-gpu',
        '--no-first-run',
        '--no-default-browser-check',
        '--mute-audio',
        `--user-data-dir=${userDataDir}`,
        '--remote-debugging-port=0',
        'about:blank',
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );

    let stderr = '';
    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
      const m = stderr.match(/DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/[^\s]+)/);
      if (m) resolve({ proc, wsUrl: m[1] });
    });
    proc.on('error', reject);
    setTimeout(() => reject(new Error(`Chrome launch timeout: ${stderr}`)), 10000);
  });
}

class CdpSession {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.events = [];

    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
}

async function main() {
  const { server, origin } = await startStaticServer(path.join(ROOT, 'docs'));
  const tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'sr-cdp-'));
  let chromeProc = null;

  try {
    const { proc, wsUrl } = await launchHeadlessChrome(tmpProfile);
    chromeProc = proc;

    const baseHttp = wsUrl.replace(/^ws:\/\//, 'http://').split('/devtools/')[0];
    const targets = await (await fetch(`${baseHttp}/json/list`)).json();
    const pageTarget = targets.find((t) => t.type === 'page');
    if (!pageTarget) throw new Error('No page target found in headless Chrome');

    const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
    await new Promise((res, rej) => {
      ws.addEventListener('open', res, { once: true });
      ws.addEventListener('error', rej, { once: true });
    });

    const cdp = new CdpSession(ws);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');
    await cdp.send('Network.enable');

    const externalRequests = [];
    const consoleErrors = [];

    const checkEvents = () => {
      for (const ev of cdp.events) {
        if (ev.method === 'Network.requestWillBeSent') {
          const url = ev.params?.request?.url || '';
          if (
            !url.startsWith(`${origin}/`) &&
            !url.startsWith('data:') &&
            url !== 'about:blank'
          ) {
            externalRequests.push(url);
          }
        }
        if (ev.method === 'Runtime.exceptionThrown') {
          consoleErrors.push(JSON.stringify(ev.params.exceptionDetails));
        }
        if (ev.method === 'Runtime.consoleAPICalled' && ev.params.type === 'error') {
          consoleErrors.push(JSON.stringify(ev.params.args));
        }
        if (ev.method === 'Log.entryAdded' && ev.params.entry?.level === 'error') {
          const url = ev.params.entry?.url || '';
          if (!url.endsWith('/favicon.ico')) {
            consoleErrors.push(ev.params.entry.text);
          }
        }
      }
      cdp.events.length = 0;
    };

    // 1. Desktop 1440x900 load & solve verification
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 2,
      mobile: false,
    });
    await cdp.send('Page.navigate', { url: `${origin}/?lang=en` });
    await new Promise((r) => setTimeout(r, 450));

    const todayStr = formatUtcDate(new Date());
    const sol = solvePuzzleBFS(generateDailyPuzzle(todayStr));

    const desktopCheck = await cdp.send('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const moves = ${JSON.stringify(sol.optimalMoves)};
        const size = window.__SIGNAL_RELAY_APP__.getState().puzzle.size;
        for (const m of moves) {
          const idx = m.r * size + m.c;
          const el = document.querySelector('[data-cell-idx="' + idx + '"]');
          if (!el) throw new Error('Missing cell ' + idx);
          el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        }
        const shareBox = document.querySelector('#srShareTextBox');
        return {
          title: document.querySelector('.sr-title')?.textContent,
          solvedGlow: document.querySelector('.sr-board-frame')?.classList.contains('solved-glow'),
          shareText: shareBox ? shareBox.textContent : '',
          overflowX: document.documentElement.scrollWidth - window.innerWidth,
        };
      })()`,
    });

    const dVal = desktopCheck.result.value;
    if (!dVal.solvedGlow || !dVal.shareText.includes('★ Par!')) {
      throw new Error(`Desktop interactive solve failed: ${JSON.stringify(dVal)}`);
    }
    if (dVal.overflowX > 0) {
      throw new Error(`Desktop horizontal overflow: ${dVal.overflowX}px`);
    }

    // 2. Switch to Mobile 390x844, toggle ZH language, check Tutorial & Archive
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 3,
      mobile: true,
    });
    await new Promise((r) => setTimeout(r, 150));

    const mobileCheck = await cdp.send('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        document.querySelector('#srLangToggle').click();
        const zhTitle = document.querySelector('.sr-title')?.textContent;
        document.querySelector('[data-nav-mode="tutorial"]').click();
        const tutBanner = document.querySelector('.sr-Banner')?.textContent || '';
        document.querySelector('[data-nav-mode="archive"]').click();
        const pillCount = document.querySelectorAll('[data-archive-date]').length;
        return {
          zhTitle,
          tutBanner: tutBanner.trim().slice(0, 40),
          pillCount,
          overflowX: document.documentElement.scrollWidth - window.innerWidth,
        };
      })()`,
    });

    const mVal = mobileCheck.result.value;
    if (mVal.zhTitle !== '信号中继' || mVal.pillCount < 10) {
      throw new Error(`Mobile ZH/Archive check failed: ${JSON.stringify(mVal)}`);
    }
    if (mVal.overflowX > 0) {
      throw new Error(`Mobile 390x844 horizontal overflow: ${mVal.overflowX}px`);
    }

    await new Promise((r) => setTimeout(r, 150));
    checkEvents();

    if (consoleErrors.length > 0) {
      throw new Error(`CDP console errors (${consoleErrors.length}): ${consoleErrors.join(' | ')}`);
    }
    if (externalRequests.length > 0) {
      throw new Error(`External network requests detected: ${externalRequests.join(', ')}`);
    }

    console.log(
      JSON.stringify(
        {
          status: 'BROWSER_CHECK_OK',
          desktop1440x900: { solvedPar: dVal.solvedGlow, overflowX: dVal.overflowX },
          mobile390x844: { zhTitle: mVal.zhTitle, archivePills: mVal.pillCount, overflowX: mVal.overflowX },
          consoleErrors: 0,
          externalNetworkRequests: 0,
        },
        null,
        2
      )
    );
    ws.close();
  } finally {
    if (chromeProc) chromeProc.kill('SIGKILL');
    server.close();
    fs.rmSync(tmpProfile, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('BROWSER_CHECK_ERR:', err.message);
  process.exit(1);
});
