#!/usr/bin/env node
/**
 * Automated 60-Second Full HD (1920x1080 @ 24fps) Demo Video Renderer
 * for Signal Relay (`信号中继` — Web, Reddit Devvit & ModelScope Studio).
 *
 * Zero external npm dependencies. Drives the live tactile spatial circuit console
 * (`docs/index.html`) over headless Chrome CDP through a real optimal BFS Par solve,
 * spoiler-free Emoji telemetry share card, instant EN/ZH toggle, 15-second interactive
 * onboarding, and 365-day Archive replay, synced with narration, mechanical rotary
 * switch clicks, optical lock chords, and EBU R128 broadcast loudness normalization.
 */

import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { generateDailyPuzzle, solvePuzzleBFS } from '../src/engine/index.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DOCS_DIR = path.join(ROOT, 'docs');

const FPS = 24;
const DURATION_SEC = 60;
const TOTAL_FRAMES = FPS * DURATION_SEC; // 1440 frames
const VIEWPORT_W = 1600;
const VIEWPORT_H = 900;
const DPR = 1.2; // Exact 1920 x 1080 Full HD output
const SAMPLE_RATE = 48000;

function resolveOutPaths(argv) {
  const outs = [path.join(DOCS_DIR, 'demo.mp4')];
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--out' && argv[i + 1]) {
      outs.push(path.resolve(argv[i + 1]));
      i += 1;
    }
  }
  return outs;
}

function findBinary(envKey, candidates) {
  const list = [process.env[envKey], ...candidates].filter(Boolean);
  for (const c of list) {
    if (c.includes('/')) {
      if (fs.existsSync(c)) return c;
    } else {
      const r = spawnSync('which', [c], { encoding: 'utf8' });
      if (r.status === 0 && r.stdout.trim()) return r.stdout.trim();
    }
  }
  throw new Error(`Required binary not found (${envKey}): tried ${list.join(', ')}`);
}

const CHROME_BIN = findBinary('CHROME_PATH', [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  'google-chrome',
  'chromium',
]);
const FFMPEG_BIN = findBinary('FFMPEG_PATH', ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', 'ffmpeg']);

const VOICE_CUES = [
  {
    id: 's1',
    startSec: 0.45,
    maxEndSec: 10.15,
    enSub: 'Daily 60s Spatial Optical & Logic-Gate Puzzle — 100% Exact BFS Par Solvable',
    zhSub: '每日 60 秒空间光路与数字逻辑门破译仪 · 连续 365 天 100% 最短步数可解',
    accent: '#f59e0b',
    text: 'Signal Relay brings a tactile sixty-second spatial circuit ritual to the web, Reddit Interactive Posts, and ModelScope Studio. Every UTC day synthesizes a fresh waveguide and logic-gate matrix proven solvable at exact BFS par.',
  },
  {
    id: 's2',
    startSec: 10.55,
    maxEndSec: 23.90,
    enSub: 'Live Optimal BFS Solve: Rotate Relays, Splitters, Inverters & AND/XOR Gates to Lock RX✓',
    zhSub: '实机最优步数破译：顺时针旋转 90° 导通琥珀正相与青色反相光束，精准命中标准杆 Par',
    accent: '#10b981',
    text: 'Watch a live optimal solve: each tap rotates a brass module ninety degrees clockwise, routing amber positive and cyan inverted beams through splitters, phase inverters, and coincidence gates until every receiver locks green right on par.',
  },
  {
    id: 's3',
    startSec: 24.45,
    maxEndSec: 33.75,
    enSub: 'Server-Verified Replay Anti-Cheat + 1-Click Spoiler-Free Emoji Telemetry Card',
    zhSub: '服务端步序重放防作弊校验 + 分布直方图 + 一键复制无剧透 Emoji 每日战绩卡',
    accent: '#38bdf8',
    text: 'Locking the circuit reveals your verified replay hash, cohort move histogram, and a spoiler-free emoji telemetry card ready for one-click Reddit comments.',
  },
  {
    id: 's4',
    startSec: 34.20,
    maxEndSec: 43.80,
    enSub: 'Instant EN / 中文 Bilingual Switch + 4-Tap Interactive Micro-Onboarding',
    zhSub: '中英双语零延迟切换 + 15 秒三关渐进式互动微教学（零门槛 4 步上手）',
    accent: '#f59e0b',
    text: 'One click switches between English and Chinese interfaces, while the fifteen-second interactive guide teaches waveguide relays, splitters, and logic gates in four taps.',
  },
  {
    id: 's5',
    startSec: 44.25,
    maxEndSec: 53.35,
    enSub: '12-Day Quick Replay + 365-Day Calendar Proof (0.58s Total Cold BFS Audit · 25/25 Tests)',
    zhSub: '历日题库回溯 + 5×5 / 6×6 盘面切换 + BFS 智能提示 · 0.58 秒穷举验证全年零死局',
    accent: '#38bdf8',
    text: 'Open the Archive to replay past UTC boards, test five-by-five or six-by-six circuits, or trigger BFS step hints, backed by twenty-five tests proving three hundred sixty-five days solvable.',
  },
  {
    id: 's6',
    startSec: 53.80,
    maxEndSec: 59.40,
    enSub: 'Signal Relay (信号中继) · MIT Open Source · Zero External Dependencies',
    zhSub: 'MIT 开源原创 IP · 零外链单文件 · Web + Reddit Devvit + 魔搭创空间同步就绪',
    accent: '#10b981',
    text: 'Signal Relay: MIT open source, zero external dependencies, built for crisp daily play everywhere.',
  },
];

function synthesizeSpeechWav(tmpDir, cue) {
  const sayCheck = spawnSync('which', ['say'], { encoding: 'utf8' });
  if (sayCheck.status !== 0) return new Float32Array(0);
  const windowSec = cue.maxEndSec - cue.startSec - 0.2;
  let rate = 184;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const aiffPath = path.join(tmpDir, `${cue.id}_${rate}.aiff`);
    const wavPath = path.join(tmpDir, `${cue.id}_${rate}.wav`);
    const sRes = spawnSync('say', ['-v', 'Samantha', '-r', String(rate), '-o', aiffPath, cue.text]);
    if (sRes.status !== 0) {
      spawnSync('say', ['-r', String(rate), '-o', aiffPath, cue.text]);
    }
    spawnSync(FFMPEG_BIN, ['-y', '-v', 'error', '-i', aiffPath, '-ar', String(SAMPLE_RATE), '-ac', '1', '-f', 'f32le', wavPath]);
    if (fs.existsSync(wavPath)) {
      const buf = fs.readFileSync(wavPath);
      const samples = new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.byteLength / 4));
      const dur = samples.length / SAMPLE_RATE;
      if (dur <= windowSec || attempt === 3) return samples;
    }
    rate += 16;
  }
  return new Float32Array(0);
}

function buildMasterAudioWav(tmpDir, sfxEvents, dropWindow) {
  const totalSamples = SAMPLE_RATE * DURATION_SEC;
  const left = new Float32Array(totalSamples);
  const right = new Float32Array(totalSamples);
  const voiceEnv = new Float32Array(totalSamples);

  for (const cue of VOICE_CUES) {
    const pcm = synthesizeSpeechWav(tmpDir, cue);
    const startIdx = Math.floor(cue.startSec * SAMPLE_RATE);
    const fadeLen = Math.min(Math.floor(0.015 * SAMPLE_RATE), Math.floor(pcm.length / 4));
    for (let i = 0; i < pcm.length && startIdx + i < totalSamples; i += 1) {
      let g = 0.92;
      if (i < fadeLen) g *= 0.5 * (1 - Math.cos((Math.PI * i) / fadeLen));
      if (i > pcm.length - fadeLen) g *= 0.5 * (1 - Math.cos((Math.PI * (pcm.length - i)) / fadeLen));
      const s = pcm[i] * g;
      left[startIdx + i] += s;
      right[startIdx + i] += s;
      voiceEnv[startIdx + i] = 1.0;
    }
  }

  const smoothEnv = new Float32Array(totalSamples);
  let env = 0;
  const atk = Math.exp(-1 / (0.04 * SAMPLE_RATE));
  const rel = Math.exp(-1 / (0.26 * SAMPLE_RATE));
  for (let i = 0; i < totalSamples; i += 1) {
    const target = voiceEnv[i];
    env = target > env ? atk * env + (1 - atk) * target : rel * env + (1 - rel) * target;
    smoothEnv[i] = env;
  }

  // Warm Dieter Rams / modular analog synth pad
  for (let i = 0; i < totalSamples; i += 1) {
    const t = i / SAMPLE_RATE;
    const freqs =
      t < dropWindow.end
        ? [146.83, 220.0, 277.18, 329.63] // D major 9 warm modular fifths
        : [146.83, 220.0, 293.66, 369.99];

    let padL = 0;
    let padR = 0;
    for (let k = 0; k < freqs.length; k += 1) {
      const f = freqs[k];
      const mod = 0.8 + 0.2 * Math.sin(2 * Math.PI * (0.14 + k * 0.04) * t + k);
      padL += Math.sin(2 * Math.PI * f * t) * mod * 0.24;
      padR += Math.sin(2 * Math.PI * f * 1.0018 * t + 0.35) * mod * 0.24;
    }

    let bgGain = 0.13 * (1.0 - 0.72 * smoothEnv[i]);
    if (t >= dropWindow.start && t <= dropWindow.end) {
      bgGain *= 0.04;
    }
    if (t < 0.55) bgGain *= t / 0.55;
    if (t > DURATION_SEC - 1.1) bgGain *= Math.max(0, (DURATION_SEC - t) / 1.1);

    left[i] += padL * bgGain;
    right[i] += padR * bgGain;
  }

  // Tactile rotary switch clicks & analog chord arpeggios
  for (const ev of sfxEvents) {
    const startIdx = Math.floor(ev.sec * SAMPLE_RATE);
    if (ev.kind === 'rotary') {
      const len = Math.floor(0.036 * SAMPLE_RATE);
      const baseFreq = 680 + (ev.step || 0) * 55;
      for (let i = 0; i < len && startIdx + i < totalSamples; i += 1) {
        const u = i / SAMPLE_RATE;
        const body = Math.sin(2 * Math.PI * baseFreq * u) * Math.exp(-u * 95);
        const detent = Math.sin(2 * Math.PI * 2150 * u) * Math.exp(-u * 240);
        const s = (body * 0.2 + detent * 0.16);
        left[startIdx + i] += s;
        right[startIdx + i] += s * 0.94;
      }
    } else if (ev.kind === 'par_chord') {
      const notes = [293.66, 369.99, 440.0, 554.37, 659.25, 880.0];
      const len = Math.floor(0.95 * SAMPLE_RATE);
      for (let i = 0; i < len && startIdx + i < totalSamples; i += 1) {
        const u = i / SAMPLE_RATE;
        let sL = 0;
        let sR = 0;
        notes.forEach((nf, idx) => {
          const delay = idx * 0.042;
          if (u >= delay) {
            const dt = u - delay;
            const tone = Math.sin(2 * Math.PI * nf * dt) * Math.exp(-dt * 4.4) * 0.10;
            sL += tone * (idx % 2 === 0 ? 1.0 : 0.72);
            sR += tone * (idx % 2 === 0 ? 0.72 : 1.0);
          }
        });
        left[startIdx + i] += sL;
        right[startIdx + i] += sR;
      }
    } else if (ev.kind === 'ui') {
      const len = Math.floor(0.028 * SAMPLE_RATE);
      for (let i = 0; i < len && startIdx + i < totalSamples; i += 1) {
        const u = i / SAMPLE_RATE;
        const s = Math.sin(2 * Math.PI * 1120 * u) * Math.exp(-u * 130) * 0.17;
        left[startIdx + i] += s;
        right[startIdx + i] += s;
      }
    }
  }

  const wavPath = path.join(tmpDir, 'master_audio.wav');
  const dataBytes = totalSamples * 4;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + dataBytes, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(2, 22);
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(SAMPLE_RATE * 4, 28);
  header.writeUInt16LE(4, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(dataBytes, 40);

  const pcm16 = Buffer.alloc(dataBytes);
  for (let i = 0; i < totalSamples; i += 1) {
    const cl = Math.max(-0.98, Math.min(0.98, left[i]));
    const cr = Math.max(-0.98, Math.min(0.98, right[i]));
    pcm16.writeInt16LE(Math.round(cl * 32767), i * 4);
    pcm16.writeInt16LE(Math.round(cr * 32767), i * 4 + 2);
  }
  fs.writeFileSync(wavPath, Buffer.concat([header, pcm16]));
  return wavPath;
}

function startStaticServer(dir) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const clean = (req.url || '/').split('?')[0];
      const rel = clean === '/' ? 'index.html' : clean.replace(/^\/+/, '');
      const fp = path.join(dir, rel);
      if (!fp.startsWith(dir) || !fs.existsSync(fp)) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(fp);
      const mime = ext === '.html' ? 'text/html; charset=utf-8' : 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': mime });
      res.end(fs.readFileSync(fp));
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, origin: `http://${server.address().address}:${server.address().port}` }));
  });
}

function launchHeadlessChrome(userDataDir) {
  return new Promise((resolve, reject) => {
    const proc = spawn(
      CHROME_BIN,
      [
        '--headless=new',
        '--disable-gpu',
        '--hide-scrollbars',
        '--mute-audio',
        '--no-first-run',
        '--no-default-browser-check',
        `--window-size=${VIEWPORT_W},${VIEWPORT_H}`,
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
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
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
  const outPaths = resolveOutPaths(process.argv.slice(2));
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sr-demo-render-'));
  const chromeProfile = path.join(tmpDir, 'chrome-profile');
  fs.mkdirSync(chromeProfile, { recursive: true });

  // Use a deterministic showcase date ('2026-11-30' 5x5 weekday OR today's board) — let's solve whatever board boots live!
  const { server, origin } = await startStaticServer(DOCS_DIR);
  let chromeProc = null;

  try {
    console.log('[1/4] Launching Headless Chrome CDP @ 1920x1080 (1536x864 @ 1.25x Retina)...');
    const { proc, wsUrl } = await launchHeadlessChrome(chromeProfile);
    chromeProc = proc;

    const baseHttp = wsUrl.replace(/^ws:\/\//, 'http://').split('/devtools/')[0];
    const targets = await (await fetch(`${baseHttp}/json/list`)).json();
    const pageTarget = targets.find((t) => t.type === 'page');
    const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
    await new Promise((res, rej) => {
      ws.addEventListener('open', res, { once: true });
      ws.addEventListener('error', rej, { once: true });
    });

    const cdp = new CdpSession(ws);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: VIEWPORT_W,
      height: VIEWPORT_H,
      deviceScaleFactor: DPR,
      mobile: false,
    });

    await cdp.send('Page.navigate', { url: `${origin}/?lang=en` });
    await new Promise((r) => setTimeout(r, 500));

    // Read active live UTC date from the booted app and compute exact optimal BFS moves
    const bootedInfo = await cdp.send('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const st = window.__SIGNAL_RELAY_APP__.getState();
        return { dateStr: st.puzzle.dateStr, size: st.puzzle.size };
      })()`,
    });
    const { dateStr, size } = bootedInfo.result.value;
    const sol = solvePuzzleBFS(generateDailyPuzzle(dateStr));
    const moveIndices = sol.optimalMoves.map((m) => m.r * size + m.c);

    // Schedule each optimal rotary move evenly across 11.2s .. 22.4s
    const solveStart = 11.2;
    const solveEnd = 22.4;
    const stepSpan = (solveEnd - solveStart) / Math.max(1, moveIndices.length);
    const scheduledMoves = moveIndices.map((cellIdx, i) => ({
      sec: Number((solveStart + (i + 0.55) * stepSpan).toFixed(3)),
      cellIdx,
      isFinal: i === moveIndices.length - 1,
      step: i,
    }));
    const finalMoveSec = scheduledMoves[scheduledMoves.length - 1].sec;

    // Also compute Stage 1 & Stage 2 Tutorial optimal clicks dynamically inside page later, and pre-schedule SFX
    const sfxEvents = [
      ...scheduledMoves.map((m) => ({ sec: m.sec, kind: m.isFinal ? 'par_chord' : 'rotary', step: m.step })),
      { sec: 26.8, kind: 'ui' }, // View Share Card / Copy Share Card
      { sec: 29.6, kind: 'ui' }, // Copy Share Card
      { sec: 34.6, kind: 'ui' }, // Toggle EN -> ZH
      { sec: 36.8, kind: 'ui' }, // Open 15s Guide
      { sec: 39.2, kind: 'par_chord' }, // Tutorial Stage 1 solve!
      { sec: 41.0, kind: 'ui' }, // Next Tutorial Stage
      { sec: 42.8, kind: 'rotary', step: 2 },
      { sec: 44.6, kind: 'ui' }, // Open Archive
      { sec: 47.4, kind: 'ui' }, // Archive pill 1
      { sec: 50.2, kind: 'ui' }, // Archive Random 5x5 / Hint
      { sec: 51.8, kind: 'rotary', step: 4 }, // BFS Hint glow
    ];

    console.log(`[2/4] Synthesizing narration + analog pad + ${scheduledMoves.length} BFS Par rotary clicks (${dateStr}, ${size}x${size})...`);
    const masterWav = buildMasterAudioWav(tmpDir, sfxEvents, {
      start: Math.max(10.6, finalMoveSec - 1.15),
      end: finalMoveSec - 0.04,
    });

    // Inject isolated broadcast HUD + dedicated non-overlapping studio header/footer strips
    await cdp.send('Runtime.evaluate', {
      expression: `(() => {
        const style = document.createElement('style');
        style.textContent = \`
          body { padding: 40px 24px 76px !important; align-items: flex-start !important; overflow: hidden !important; }
          .sr-shell { max-width: 1420px !important; padding: 10px 20px 12px !important; transform: scale(0.87); transform-origin: top center; }
          .sr-topbar { padding-bottom: 8px !important; }
          .sr-console { gap: 14px !important; margin-top: 8px !important; }
          .sr-lcd-strip { padding: 6px 12px !important; margin-bottom: 8px !important; }
          .sr-board-viewport { padding: 6px !important; }
          .sr-board-viewport svg { max-height: 328px !important; }
          .sr-inspector { padding: 7px 12px !important; margin-top: 6px !important; min-height: 44px !important; }
          .sr-keybar { margin-top: 8px !important; gap: 8px !important; }
          .sr-key { padding: 7px 10px !important; }
          .sr-side-col { gap: 8px !important; }
          .sr-card { padding: 9px 12px !important; }
          .sr-legend-list { gap: 4px !important; }
          .sr-legend-item { padding: 4px 7px !important; font-size: 11.5px !important; }
          #__demo_hud__ {
            position: fixed; inset: 0; pointer-events: none; z-index: 2147483647;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
          }
          #__hud_topbar__ {
            position: fixed; top: 0; left: 0; right: 0; height: 34px;
            background: #14181f; border-bottom: 1px solid rgba(245, 158, 11, 0.38);
            padding: 0 22px; display: flex; align-items: center; justify-content: space-between;
            color: #f8fafc; font-size: 11.5px; font-weight: 600; z-index: 10;
          }
          #__hud_dot__ {
            display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: #f59e0b;
            box-shadow: 0 0 9px #f59e0b; margin-right: 8px;
          }
          #__hud_caption__ {
            position: fixed; left: 0; right: 0; bottom: 0; height: 68px;
            background: rgba(17, 21, 28, 0.98);
            border-top: 1px solid rgba(245, 158, 11, 0.38);
            padding: 8px 28px 10px;
            display: flex; flex-direction: column; justify-content: center; align-items: center; gap: 2px;
            z-index: 10;
          }
          #__hud_en__ {
            font-size: 14.5px; font-weight: 700; color: #f8fafc; line-height: 1.28;
          }
          #__hud_zh__ {
            font-size: 13px; font-weight: 500; color: #cbd5e1; line-height: 1.28;
          }
          #__hud_progress__ {
            position: absolute; left: 0; bottom: 0; height: 3px; background: #f59e0b; width: 0%;
          }
          #__hud_endcard__ {
            position: fixed; left: 0; right: 0; top: 34px; bottom: 68px;
            background: rgba(15, 18, 24, 0.88);
            display: flex; align-items: center; justify-content: center;
            opacity: 0; z-index: 9;
          }
          .endcard-box {
            background: #181d25; border: 1px solid rgba(245, 158, 11, 0.52);
            border-radius: 18px; padding: 26px 38px; max-width: 860px; text-align: center;
            box-shadow: 0 24px 60px rgba(0,0,0,0.68); color: #f8fafc;
          }
          #__hud_cursor__ {
            position: fixed; left: 0; top: 0; width: 26px; height: 26px;
            transform: translate(-4px, -3px);
            filter: drop-shadow(0 3px 8px rgba(0,0,0,0.55));
            z-index: 12;
          }
          #__hud_ripple__ {
            position: fixed; left: 0; top: 0; width: 46px; height: 46px;
            margin-left: -23px; margin-top: -23px; border-radius: 50%;
            border: 2.5px solid #f59e0b; opacity: 0; transform: scale(0.3);
            z-index: 11;
          }
          #__hud_fade__ {
            position: fixed; inset: 0; background: #11151c; opacity: 1; z-index: 20;
          }
        \`;
        document.head.appendChild(style);

        const hud = document.createElement('div');
        hud.id = '__demo_hud__';
        hud.innerHTML = \`
          <div id="__hud_topbar__">
            <div style="display:flex;align-items:center;"><span id="__hud_dot__"></span><span>Signal Relay · 信号中继 // Daily Spatial Optical &amp; Logic-Gate Puzzle</span></div>
            <div style="font-family:monospace;font-size:11px;color:#cbd5e1;">Web · Reddit Devvit · ModelScope Studio · AI Voiceover</div>
          </div>
          <div id="__hud_endcard__">
            <div class="endcard-box">
              <div style="font-family:monospace;font-size:12px;color:#fbbf24;font-weight:700;letter-spacing:0.08em;margin-bottom:8px;">MIT OPEN SOURCE · 100% ORIGINAL IP · ZERO CDN DEPENDENCIES</div>
              <div style="font-size:27px;font-weight:800;margin-bottom:8px;">⚡ Signal Relay · 信号中继</div>
              <div style="font-size:14px;color:#cbd5e1;margin-bottom:14px;">365 Consecutive UTC Days Proven Solvable at Exact BFS Par (0.58s Audit) · Pure WebAudio Synth · Server Replay Anti-Cheat</div>
              <svg id="__hud_wave__" width="720" height="44" viewBox="0 0 720 44" style="margin:0 auto 14px;display:block;"></svg>
              <div style="font-family:monospace;display:flex;gap:12px;justify-content:center;flex-wrap:wrap;font-size:12px;">
                <span style="background:rgba(16,185,129,0.16);color:#34d399;border:1px solid rgba(16,185,129,0.42);padding:5px 12px;border-radius:6px;">25 / 25 Automated Tests PASS</span>
                <span style="background:rgba(245,158,11,0.16);color:#fbbf24;border:1px solid rgba(245,158,11,0.42);padding:5px 12px;border-radius:6px;">Reddit Devvit + ModelScope Ready</span>
                <span style="background:rgba(56,189,248,0.16);color:#38bdf8;border:1px solid rgba(56,189,248,0.42);padding:5px 12px;border-radius:6px;">z121245017-ai.github.io/signal-relay-daily</span>
              </div>
            </div>
          </div>
          <div id="__hud_ripple__"></div>
          <svg id="__hud_cursor__" viewBox="0 0 28 28">
            <path d="M4 3 L23 13 L14 15.5 L18 24 L14.5 25.5 L10.5 17 L4 22 Z" fill="#f8fafc" stroke="#111827" stroke-width="2" stroke-linejoin="round"/>
            <circle cx="6.5" cy="5.5" r="2.5" fill="#f59e0b"/>
          </svg>
          <div id="__hud_caption__">
            <div id="__hud_en__"></div>
            <div id="__hud_zh__"></div>
            <div id="__hud_progress__"></div>
          </div>
          <div id="__hud_fade__"></div>
        \`;
        document.body.appendChild(hud);

        const cues = ${JSON.stringify(VOICE_CUES)};
        const moves = ${JSON.stringify(scheduledMoves)};

        function centerOf(sel, rx = 0.5, ry = 0.5) {
          const el = document.querySelector(sel);
          if (!el) return { x: 620, y: 420 };
          const r = el.getBoundingClientRect();
          return { x: r.left + r.width * rx, y: r.top + r.height * ry };
        }

        function ease(u) {
          const c = Math.max(0, Math.min(1, u));
          return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
        }

        const fired = new Set();
        let rippleStart = -10;
        let ripplePos = { x: 0, y: 0 };
        let lastAnchor = centerOf('.sr-board-viewport', 0.25, 0.25);

        function fireOnce(key, fn, clickPos) {
          if (fired.has(key)) return;
          fired.add(key);
          fn();
          if (clickPos) {
            rippleStart = window.__curT || 0;
            ripplePos = clickPos;
            lastAnchor = clickPos;
          }
        }

        window.__stepDemoFrame = function(t) {
          window.__curT = t;

          const fadeEl = document.getElementById('__hud_fade__');
          const fadeAlpha = t < 0.45 ? 1 - (t / 0.45) : (t > 59.35 ? (t - 59.35) / 0.65 : 0);
          fadeEl.style.opacity = Math.max(0, Math.min(1, fadeAlpha)).toFixed(3);

          const dot = document.getElementById('__hud_dot__');
          dot.style.transform = 'scale(' + (0.9 + 0.22 * Math.sin(t * 5.0)).toFixed(3) + ')';
          document.getElementById('__hud_progress__').style.width = ((t / 60) * 100).toFixed(2) + '%';

          let activeCue = cues[0];
          for (const c of cues) {
            if (t >= c.startSec - 0.25) activeCue = c;
          }
          document.getElementById('__hud_en__').textContent = activeCue.enSub;
          document.getElementById('__hud_zh__').textContent = activeCue.zhSub;
          document.getElementById('__hud_progress__').style.background = activeCue.accent;

          let pos = lastAnchor;

          if (t < 10.6) {
            // Inspect oscillators, modules, and RX terminals across Today's board
            const cells = [0, Math.floor(${size * size} * 0.28), Math.floor(${size * size} * 0.54), Math.floor(${size * size} * 0.78), ${size * size - 1}];
            const segDur = 10.6 / (cells.length - 1);
            const segIdx = Math.min(cells.length - 2, Math.floor(t / segDur));
            const u = ease((t - segIdx * segDur) / segDur);
            const a = centerOf('[data-cell-idx="' + cells[segIdx] + '"]');
            const b = centerOf('[data-cell-idx="' + cells[segIdx + 1] + '"]');
            pos = { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
            if (t > 1.2 && Math.floor(t * 2) !== Math.floor((t - 0.042) * 2)) {
              const hoverEl = document.querySelector('[data-cell-idx="' + cells[segIdx + 1] + '"]');
              hoverEl?.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
            }
          } else if (t < 24.4) {
            // Execute every optimal BFS move step-by-step!
            let nextMove = moves[moves.length - 1];
            let prevSec = 10.6;
            let prevPos = centerOf('[data-cell-idx="' + (${size * size - 1}) + '"]');
            for (let i = 0; i < moves.length; i += 1) {
              const m = moves[i];
              if (t >= m.sec) {
                const cPos = centerOf('[data-cell-idx="' + m.cellIdx + '"]');
                fireOnce('move_' + i, () => {
                  const el = document.querySelector('[data-cell-idx="' + m.cellIdx + '"]');
                  el?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
                }, cPos);
                prevSec = m.sec;
                prevPos = cPos;
              } else {
                nextMove = m;
                break;
              }
            }
            const targetPos = t >= moves[moves.length - 1].sec
              ? centerOf('.sr-board-viewport', 0.5 + 0.12 * Math.sin(t * 2.5), 0.5)
              : centerOf('[data-cell-idx="' + nextMove.cellIdx + '"]');
            const span = Math.max(0.25, nextMove.sec - prevSec);
            const u = ease((t - prevSec) / span);
            pos = { x: prevPos.x + (targetPos.x - prevPos.x) * u, y: prevPos.y + (targetPos.y - prevPos.y) * u };
          } else if (t < 34.0) {
            // Inspect Share Card & click Copy Share Card at 29.6s
            const bShareTab = centerOf('[data-nav-mode="share"]');
            if (t >= 26.8) {
              fireOnce('open_share_tab', () => {
                document.querySelector('[data-nav-mode="share"]')?.click();
              }, bShareTab);
            }
            if (t < 26.8) {
              const a = centerOf('.sr-board-viewport', 0.5, 0.5);
              const u = ease((t - 24.4) / 2.2);
              pos = { x: a.x + (bShareTab.x - a.x) * u, y: a.y + (bShareTab.y - a.y) * u };
            } else if (t < 29.6) {
              const bCopy = centerOf('#srCopyShareBtn');
              const u = ease((t - 26.8) / 2.5);
              pos = { x: bShareTab.x + (bCopy.x - bShareTab.x) * u, y: bShareTab.y + (bCopy.y - bShareTab.y) * u };
            } else {
              const bCopy = centerOf('#srCopyShareBtn');
              fireOnce('copy_share', () => {
                document.getElementById('srCopyShareBtn')?.click();
              }, bCopy);
              const bBox = centerOf('#srShareTextBox', 0.5 + 0.15 * Math.sin(t * 2), 0.5);
              const u = ease((t - 29.6) / 1.4);
              pos = { x: bCopy.x + (bBox.x - bCopy.x) * u, y: bCopy.y + (bBox.y - bCopy.y) * u };
            }
          } else if (t < 44.2) {
            // 34.6s: Toggle EN -> 中文! 36.8s: Click 15s Guide! 39.2s: Solve Stage 1! 41.0s: Next Stage! 42.8s: Tap Stage 2!
            const bLang = centerOf('#srLangToggle');
            const bTut = centerOf('[data-nav-mode="tutorial"]');
            if (t < 36.6) {
              const a = centerOf('#srShareTextBox');
              const u = ease((t - 34.0) / 0.55);
              pos = t < 34.8 ? { x: a.x + (bLang.x - a.x) * u, y: a.y + (bLang.y - a.y) * u } : { x: bLang.x + (bTut.x - bLang.x) * ease((t - 35.0) / 1.5), y: bLang.y + (bTut.y - bLang.y) * ease((t - 35.0) / 1.5) };
              if (t >= 34.6) {
                fireOnce('toggle_zh', () => {
                  document.getElementById('srLangToggle')?.click();
                }, bLang);
              }
            } else if (t < 40.6) {
              if (t >= 36.8) {
                fireOnce('open_tutorial', () => {
                  document.querySelector('[data-nav-mode="tutorial"]')?.click();
                }, bTut);
              }
              // Stage 1 center rotatable cell is index 4 (row 1, col 1 on 3x3)
              const c4 = centerOf('[data-cell-idx="4"]');
              const u = ease((t - 37.0) / 1.8);
              pos = { x: bTut.x + (c4.x - bTut.x) * u, y: bTut.y + (c4.y - bTut.y) * u };
              if (t >= 39.2) {
                fireOnce('solve_tut_1', () => {
                  document.querySelector('[data-cell-idx="4"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
                }, c4);
              }
            } else {
              const bNext = centerOf('#srTutNextBtn');
              if (t >= 41.0) {
                fireOnce('next_tut_2', () => {
                  document.getElementById('srTutNextBtn')?.click();
                }, bNext);
              }
              const cMid = centerOf('[data-cell-idx="4"]');
              pos = t < 41.2 ? bNext : { x: bNext.x + (cMid.x - bNext.x) * ease((t - 41.2) / 1.3), y: bNext.y + (cMid.y - bNext.y) * ease((t - 41.2) / 1.3) };
              if (t >= 42.8) {
                fireOnce('tap_tut_2', () => {
                  document.querySelector('[data-cell-idx="4"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
                }, cMid);
              }
            }
          } else if (t < 53.6) {
            // 44.6s: Open Archive -> 47.4s: Click past date pill -> 50.2s: Click Random 5x5 -> 51.8s: Click BFS Hint!
            const bArch = centerOf('[data-nav-mode="archive"]');
            if (t >= 44.6) {
              fireOnce('open_archive', () => {
                document.querySelector('[data-nav-mode="archive"]')?.click();
              }, bArch);
            }
            if (t < 47.2) {
              const pills = document.querySelectorAll('[data-archive-date]');
              const pTarget = pills[2] ? (() => { const r = pills[2].getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })() : bArch;
              const u = ease((t - 44.8) / 2.2);
              pos = { x: bArch.x + (pTarget.x - bArch.x) * u, y: bArch.y + (pTarget.y - bArch.y) * u };
            } else if (t < 50.0) {
              const pills = document.querySelectorAll('[data-archive-date]');
              const p2 = pills[2];
              const pPos = p2 ? (() => { const r = p2.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })() : bArch;
              fireOnce('click_arch_pill', () => { p2?.click(); }, pPos);
              const bRand5 = centerOf('#srRand5Btn');
              const u = ease((t - 47.5) / 2.2);
              pos = { x: pPos.x + (bRand5.x - pPos.x) * u, y: pPos.y + (bRand5.y - pPos.y) * u };
            } else {
              const bRand5 = centerOf('#srRand5Btn');
              fireOnce('click_rand5', () => { document.getElementById('srRand5Btn')?.click(); }, bRand5);
              const bHint = centerOf('#srHintBtn');
              const u = ease((t - 50.2) / 1.4);
              pos = { x: bRand5.x + (bHint.x - bRand5.x) * u, y: bRand5.y + (bHint.y - bRand5.y) * u };
              if (t >= 51.8) {
                fireOnce('click_hint', () => { document.getElementById('srHintBtn')?.click(); }, bHint);
              }
            }
          } else {
            // Closing card (53.6s .. 60.0s)
            const endCard = document.getElementById('__hud_endcard__');
            const eu = ease((t - 53.8) / 0.55);
            endCard.style.opacity = eu.toFixed(3);
            const waveSvg = document.getElementById('__hud_wave__');
            if (waveSvg) {
              const ptsPos = [];
              const ptsNeg = [];
              for (let x = 0; x <= 720; x += 8) {
                const yPos = 22 + Math.sin(x * 0.028 - t * 6.0) * 11;
                const yNeg = 22 - Math.sin(x * 0.028 - t * 6.0) * 11;
                ptsPos.push(x + ',' + yPos.toFixed(1));
                ptsNeg.push(x + ',' + yNeg.toFixed(1));
              }
              waveSvg.innerHTML =
                '<polyline fill="none" stroke="#38bdf8" stroke-width="2.0" opacity="0.75" points="' + ptsNeg.join(' ') + '"/>' +
                '<polyline fill="none" stroke="#f59e0b" stroke-width="2.4" points="' + ptsPos.join(' ') + '"/>';
            }
            pos = { x: 800 + 205 * Math.cos(t * 1.65), y: 440 + 70 * Math.sin(t * 1.65) };
          }

          const mx = pos.x + 2.0 * Math.sin(t * 3.0);
          const my = pos.y + 1.6 * Math.cos(t * 2.6);
          const curEl = document.getElementById('__hud_cursor__');
          curEl.style.left = mx.toFixed(1) + 'px';
          curEl.style.top = my.toFixed(1) + 'px';

          const rip = document.getElementById('__hud_ripple__');
          const dtRip = t - rippleStart;
          if (dtRip >= 0 && dtRip <= 0.55) {
            const p = dtRip / 0.55;
            rip.style.left = ripplePos.x.toFixed(1) + 'px';
            rip.style.top = ripplePos.y.toFixed(1) + 'px';
            rip.style.opacity = (1 - p).toFixed(3);
            rip.style.transform = 'scale(' + (0.35 + 1.35 * p).toFixed(3) + ')';
          } else {
            rip.style.opacity = '0';
          }
        };
      })()`,
    });

    console.log(`[3/4] Capturing ${TOTAL_FRAMES} Retina frames (${DURATION_SEC}s @ ${FPS}fps) -> FFmpeg H.264 + EBU R128 loudnorm...`);
    const primaryOut = outPaths[0];
    fs.mkdirSync(path.dirname(primaryOut), { recursive: true });

    const ffArgs = [
      '-y',
      '-v', 'error',
      '-f', 'image2pipe',
      '-vcodec', 'mjpeg',
      '-framerate', String(FPS),
      '-i', '-',
      '-i', masterWav,
      '-filter:a', 'loudnorm=I=-15:TP=-1.5:LRA=9,aresample=48000',
      '-c:v', 'libx264',
      '-preset', 'medium',
      '-crf', '20',
      '-pix_fmt', 'yuv420p',
      '-r', String(FPS),
      '-c:a', 'aac',
      '-ar', '48000',
      '-b:a', '192k',
      '-shortest',
      '-movflags', '+faststart',
      primaryOut,
    ];
    const ff = spawn(FFMPEG_BIN, ffArgs, { stdio: ['pipe', 'inherit', 'pipe'] });
    let ffErr = '';
    ff.stderr.on('data', (d) => { ffErr += d.toString(); });

    for (let f = 0; f < TOTAL_FRAMES; f += 1) {
      const t = f / FPS;
      await cdp.send('Runtime.evaluate', { expression: `window.__stepDemoFrame(${t.toFixed(4)})` });
      const shot = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 92 });
      const buf = Buffer.from(shot.data, 'base64');
      if (!ff.stdin.write(buf)) {
        await new Promise((r) => ff.stdin.once('drain', r));
      }
      if ((f + 1) % 240 === 0) {
        console.log(`  rendered ${f + 1}/${TOTAL_FRAMES} frames (${((f + 1) / FPS).toFixed(0)}s)...`);
      }
    }

    ff.stdin.end();
    const exitCode = await new Promise((res) => ff.on('close', res));
    if (exitCode !== 0) {
      throw new Error(`FFmpeg exited ${exitCode}: ${ffErr}`);
    }

    for (const extra of outPaths.slice(1)) {
      fs.mkdirSync(path.dirname(extra), { recursive: true });
      fs.copyFileSync(primaryOut, extra);
    }

    const stat = fs.statSync(primaryOut);
    console.log(`[4/4] SUCCESS: Rendered ${primaryOut} (${(stat.size / (1024 * 1024)).toFixed(2)} MiB)`);
    ws.close();
  } finally {
    if (chromeProc) chromeProc.kill('SIGKILL');
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('RENDER_DEMO_ERR:', err);
  process.exit(1);
});
