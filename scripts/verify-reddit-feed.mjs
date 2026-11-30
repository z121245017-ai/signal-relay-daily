import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import { generateDailyPuzzle, simulateBoard } from '../src/engine/index.mjs';
import { renderCircuitBoard } from '../src/ui/board.mjs';

const postedDate = '2026-11-28';
const puzzle = generateDailyPuzzle(postedDate);
const boardSvg = renderCircuitBoard(puzzle, simulateBoard(puzzle));

const chrome = [
  process.env.CHROME_BIN,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome',
].find((file) => file && existsSync(file));

test('feed layout fits the Reddit iframe with the entire board and launch control visible', async (t) => {
  assert.ok(chrome, 'Set CHROME_BIN to a local Chromium executable');
  const directory = await mkdtemp(path.join(tmpdir(), 'signal-relay-layout-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const client = (file) => readFile(new URL('../src/client/' + file, import.meta.url), 'utf8');
  const card = (await client('index.html'))
    .replace('<link rel="stylesheet" href="./preview.css" />', '<style>' + await client('preview.css') + '</style>')
    .replace('<script type="module" src="./preview.mjs"></script>', '')
    .replace('Daily circuit</time>', postedDate + ' UTC</time>')
    .replace('aria-label="Starting circuit"></figure>', 'aria-label="Starting circuit">' + boardSvg + '</figure>')
    .replace('aria-live="polite"></p>', 'aria-live="polite">6 × 6 grid · 9 moves to par</p>');
  const sizes = [[320,420], [320,512], [390,420], [390,512], [880,420], [880,512]];
  const fixture = path.join(directory, 'frames.html');
  await writeFile(fixture, `<!doctype html><body><output></output><script>
    const card = ${JSON.stringify(card).replaceAll('<', '\\u003c')};
    const frames = ${JSON.stringify(sizes)}.map(([width, height]) => new Promise(resolve => {
      const f = document.createElement('iframe');
      f.width = width; f.height = height; f.srcdoc = card;
      f.onload = () => {
        const doc = f.contentDocument;
        const rect = (selector) => doc.querySelector(selector).getBoundingClientRect();
        const board = rect('#board svg'), play = rect('#play');
        resolve({ width, height, scroll: [doc.documentElement.scrollWidth, doc.documentElement.scrollHeight],
          board: [board.left,board.top,board.right,board.bottom], play: [play.left,play.top,play.right,play.bottom] });
      };
      document.body.append(f);
    }));
    Promise.all(frames).then(rows => document.querySelector('output').textContent = JSON.stringify(rows));
  </script>`);
  const { stdout } = await promisify(execFile)(chrome, [
    '--headless=new', '--disable-gpu', '--disable-background-networking', '--no-first-run', '--no-default-browser-check',
    '--user-data-dir=' + path.join(directory, 'profile'), '--dump-dom', pathToFileURL(fixture).href,
  ], { timeout: 20000, maxBuffer: 4 * 1024 * 1024 });
  const rows = JSON.parse(stdout.match(/<output>([^<]+)<\/output>/)?.[1] ?? 'null');
  assert.equal(rows?.length, sizes.length);
  for (const { width, height, scroll, board, play } of rows) {
    assert.deepEqual(scroll, [width, height], 'frame ' + width + '×' + height);
    for (const [left, top, right, bottom] of [board, play]) {
      assert.ok(left >= 0 && top >= 0 && right <= width && bottom <= height);
      assert.ok(right > left && bottom > top);
    }
    assert.ok(board[2] - board[0] > 100 && play[3] - play[1] >= 44);
  }
});
