import { context, requestExpandedMode } from '@devvit/web/client';
import { simulateBoard } from '../engine/circuit.mjs';
import { generateDailyPuzzle } from '../engine/generator.mjs';
import { formatUtcDate, isValidDateStr } from '../engine/prng.mjs';
import { renderCircuitBoard } from '../ui/board.mjs';

const date = context?.postData?.dateStr;
const puzzle = generateDailyPuzzle(isValidDateStr(date) ? date : formatUtcDate());
const zh = navigator.language.toLowerCase().startsWith('zh');
const issue = document.getElementById('issue');
issue.dateTime = puzzle.dateStr;
issue.textContent = `${puzzle.dateStr} UTC`;
document.documentElement.lang = zh ? 'zh' : 'en';
const board = document.getElementById('board');
board.innerHTML = renderCircuitBoard(puzzle, simulateBoard(puzzle));
const stats = document.getElementById('stats');
stats.textContent = zh
  ? `${puzzle.size} × ${puzzle.size} 格 · 最少 ${puzzle.par} 步`
  : `${puzzle.size} × ${puzzle.size} grid · ${puzzle.par} moves to par`;

const play = document.getElementById('play');
if (zh) {
  document.querySelector('h1').textContent = '信号中继';
  document.getElementById('instructions').textContent = '旋转元件，点亮所有接收器。';
  play.querySelector('span').textContent = '开始游戏';
  board.setAttribute('aria-label', '初始电路');
  board.querySelector('svg').setAttribute('aria-label', '电路棋盘');
}

play.addEventListener('click', (event) => {
  if (!context?.postId) return; // A plain local preview follows the link.
  event.preventDefault();
  try {
    requestExpandedMode(event, 'game');
  } catch {
    stats.textContent = zh ? '未能打开游戏，请再点一次。' : 'Game did not open. Try Play circuit again.';
  }
});
