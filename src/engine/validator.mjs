/**
 * Server-Verifiable Move Replay Anti-Cheat Validator & Spoiler-Free Share Formatter.
 */

import { isRotatableCell, simulateBoard } from './circuit.mjs';
import { generateDailyPuzzle } from './generator.mjs';
import { hashSeedString, isValidDateStr } from './prng.mjs';

export const MAX_REPLAY_MOVES = 200;

export function verifySolutionReplay(dateStr, moves, options = {}) {
  if (!isValidDateStr(dateStr)) {
    return { valid: false, reason: 'INVALID_DATE', dateStr };
  }
  if (!Array.isArray(moves)) {
    return { valid: false, reason: 'INVALID_MOVES_FORMAT', dateStr };
  }
  if (moves.length === 0) {
    return { valid: false, reason: 'EMPTY_MOVES', dateStr };
  }
  if (moves.length > MAX_REPLAY_MOVES) {
    return { valid: false, reason: 'MOVE_LIMIT_EXCEEDED', dateStr };
  }

  const puzzle = options.puzzle || generateDailyPuzzle(dateStr);
  const { size, cells, par } = puzzle;
  const rots = cells.map((c) => c.rot & 3);
  const moveTelemetryRows = [];

  for (let step = 0; step < moves.length; step++) {
    const mv = moves[step];
    if (!mv || !Number.isInteger(mv.r) || !Number.isInteger(mv.c)) {
      return { valid: false, reason: 'MALFORMED_MOVE_COORDINATE', step, dateStr };
    }
    if (mv.r < 0 || mv.r >= size || mv.c < 0 || mv.c >= size) {
      return { valid: false, reason: 'MOVE_OUT_OF_BOUNDS', step, dateStr };
    }
    const idx = mv.r * size + mv.c;
    const cell = cells[idx];
    if (!isRotatableCell(cell)) {
      return { valid: false, reason: 'NON_ROTATABLE_CELL', step, dateStr };
    }

    rots[idx] = (rots[idx] + 1) & 3;
    const sim = simulateBoard(puzzle, rots);

    // Record spoiler-free node lock status row (Receivers + Logic Gates)
    const rowEmojis = sim.telemetryNodes.map((node) => {
      if (node.status === 'LOCKED') return '🟩';
      if (node.status === 'PARTIAL' || node.status === 'PHASE_MISMATCH') return '🟨';
      return '⬜';
    });
    moveTelemetryRows.push(rowEmojis.join(''));

    // Reject padding extra moves after circuit already locked
    if (sim.allReceiversLocked && step < moves.length - 1) {
      return { valid: false, reason: 'MOVES_AFTER_SOLVE', step, dateStr };
    }
  }

  const finalSim = simulateBoard(puzzle, rots);
  if (!finalSim.allReceiversLocked) {
    return {
      valid: false,
      reason: 'CIRCUIT_NOT_SOLVED',
      dateStr,
      lockedReceivers: finalSim.lockedReceivers,
      totalReceivers: finalSim.totalReceivers,
    };
  }

  const moveCount = moves.length;
  const deltaFromPar = moveCount - par;
  const rating =
    deltaFromPar <= 0
      ? 'PAR_MASTER'
      : deltaFromPar <= 2
        ? 'CLEAN_LOCK'
        : 'SIGNAL_LOCKED';

  const canonicalKey = moves.map((m) => `${m.r},${m.c}`).join(';');
  const replayHash = hashSeedString(`${dateStr}::${canonicalKey}`).toString(16).padStart(8, '0');

  return {
    valid: true,
    dateStr,
    puzzleNumber: puzzle.puzzleNumber,
    size,
    par,
    moveCount,
    deltaFromPar,
    rating,
    replayHash,
    moveTelemetryRows,
  };
}

/**
 * Builds a spoiler-free Wordle-style telemetry emoji card.
 */
export function formatShareCard(verification, meta = {}) {
  const lang = meta.lang === 'zh' ? 'zh' : 'en';
  const { dateStr, moveCount, par, deltaFromPar, moveTelemetryRows = [] } = verification;
  const streak = meta.streak ?? 1;
  const percentileTop = meta.percentileTop ?? (deltaFromPar <= 0 ? 8 : deltaFromPar === 1 ? 24 : 48);

  const badgeEn =
    deltaFromPar <= 0 ? '★ Par!' : `(+${deltaFromPar})`;
  const badgeZh =
    deltaFromPar <= 0 ? '★ 满分标准杆!' : `(+${deltaFromPar} 步)`;

  const header =
    lang === 'zh'
      ? `⚡ 信号中继 Signal Relay #${dateStr} · ${moveCount}/${par} 步 ${badgeZh}`
      : `⚡ Signal Relay #${dateStr} · ${moveCount}/${par} moves ${badgeEn}`;

  // Cap displayed rows to 8 (first 3 + ellipsis + last 4) so long solves stay compact
  let rows = moveTelemetryRows;
  if (rows.length > 8) {
    rows = [...rows.slice(0, 3), '⋯', ...rows.slice(-4)];
  }

  if (meta.includeStats === false) return [header, ...rows].join('\n');

  const footer =
    lang === 'zh'
      ? `🔥 连胜 ${streak} 天 · 击败 ${100 - percentileTop}% 玩家`
      : `🔥 Streak ${streak} · Top ${percentileTop}%`;

  return [header, ...rows, footer].join('\n');
}
