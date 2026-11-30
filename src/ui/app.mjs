/**
 * Signal Relay Daily — Interactive Hardware Instrument UI Controller.
 */

import {
  TILE_TYPES,
  addUtcDays,
  buildMoveHistogram,
  formatShareCard,
  formatUtcDate,
  generateDailyPuzzle,
  getTutorialStages,
  isRotatableCell,
  isValidDateStr,
  simulateBoard,
  solvePuzzleBFS,
  verifySolutionReplay,
} from '../engine/index.mjs';
import { createHardwareAudio } from './audio.mjs';
import { I18N } from './i18n.mjs';

const STORAGE_KEY = 'signal_relay_ledger_v1';

function loadLedger(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return { solves: {}, currentStreak: 0, maxStreak: 0, lastSolvedDate: null };
    const parsed = JSON.parse(raw);
    return {
      solves: parsed.solves || {},
      currentStreak: Number(parsed.currentStreak || 0),
      maxStreak: Number(parsed.maxStreak || 0),
      lastSolvedDate: parsed.lastSolvedDate || null,
    };
  } catch {
    return { solves: {}, currentStreak: 0, maxStreak: 0, lastSolvedDate: null };
  }
}

function saveLedger(key, ledger) {
  try {
    localStorage.setItem(key, JSON.stringify(ledger));
  } catch {
    // ignore private mode storage limits
  }
}

function detectInitialLang() {
  try {
    const params = new URLSearchParams(window.location.search);
    const q = params.get('lang');
    if (q === 'zh' || q === 'en') return q;
    const saved = localStorage.getItem('sr_lang');
    if (saved === 'zh' || saved === 'en') return saved;
  } catch {
    // ignore
  }
  const nav = (navigator.language || '').toLowerCase();
  return nav.startsWith('zh') ? 'zh' : 'en';
}

export function mountSignalRelayApp(rootEl, redditHost = null) {
  const audio = createHardwareAudio();
  const todayUtc = isValidDateStr(redditHost?.dateStr) ? redditHost.dateStr : formatUtcDate(new Date());
  const tutorialStages = getTutorialStages();
  const ledgerKey = redditHost ? `${STORAGE_KEY}:reddit:${redditHost.userId || 'guest'}` : STORAGE_KEY;

  const state = {
    lang: detectInitialLang(),
    mode: 'daily', // 'daily' | 'archive' | 'tutorial' | 'share'
    activeDate: todayUtc,
    customSize: null,
    tutorialIdx: 0,
    puzzle: null,
    rots: [],
    visualDeg: [],
    moves: [], // [{ r, c, prevDeg }]
    hintCell: null,
    inspectedIdx: null,
    startedAtMs: Date.now(),
    elapsedSec: 0,
    solvedVerification: null,
    toastMsg: '',
    ledger: loadLedger(ledgerKey),
    devvitHost: {
      active: Boolean(redditHost?.userId),
      username: null,
      topLeaderboard: [],
    },
  };

  let timerHandle = null;
  let receivedSolveAck = false;

  function t(key) {
    return I18N[state.lang][key] || I18N.en[key] || key;
  }

  function rememberServerStreak(streak) {
    if (!streak) return;
    state.ledger.currentStreak = Number(streak.currentStreak);
    state.ledger.maxStreak = Number(streak.maxStreak);
    state.ledger.lastSolvedDate = streak.lastSolvedDate || null;
    saveLedger(ledgerKey, state.ledger);
  }

  async function postToDevvit(payload) {
    if (!redditHost || (!redditHost.userId && payload.type !== 'SR_WEBVIEW_READY')) return;
    let inner;
    try {
      inner = await redditHost.send(payload);
    } catch {
      state.toastMsg = t('redditUnavailableToast');
      renderAll();
      return;
    }
    if (inner && inner.type === 'SR_HOST_INIT') {
      state.devvitHost.username = inner.username || null;
      if (!receivedSolveAck) rememberServerStreak(inner.streak);
      if (!receivedSolveAck && Array.isArray(inner.topLeaderboard)) {
        state.devvitHost.topLeaderboard = inner.topLeaderboard;
      }
      renderAll();
    } else if (inner && inner.type === 'SR_SUBMIT_ACK' && inner.result?.ok) {
      receivedSolveAck = true;
      rememberServerStreak(inner.result.streak);
      state.devvitHost.topLeaderboard = inner.result.topLeaderboard || [];
      renderAll();
    } else if (inner && inner.type === 'SR_COMMENT_POSTED') {
      state.toastMsg = t(inner.ok ? 'redditPostedToast' : 'redditUnavailableToast');
      renderAll();
    }
  }

  function loadPuzzleIntoState(puzzleObj) {
    state.puzzle = puzzleObj;
    state.rots = puzzleObj.cells.map((c) => c.rot & 3);
    state.visualDeg = puzzleObj.cells.map((c) => (c.rot & 3) * 90);
    state.moves = [];
    state.hintCell = null;
    state.inspectedIdx = null;
    state.solvedVerification = null;
    state.toastMsg = '';
    state.startedAtMs = Date.now();
    state.elapsedSec = 0;

    // Restore the same board, move count and clock as the verified saved result.
    if (state.mode === 'daily' && state.ledger.solves[puzzleObj.dateStr]) {
      const saved = state.ledger.solves[puzzleObj.dateStr];
      if (Array.isArray(saved.moves)) {
        const check = verifySolutionReplay(puzzleObj.dateStr, saved.moves, { puzzle: puzzleObj });
        if (check.valid) {
          state.moves = saved.moves.map(({ r, c }) => ({ r, c }));
          for (const { r, c } of state.moves) {
            const idx = r * puzzleObj.size + c;
            state.rots[idx] = (state.rots[idx] + 1) & 3;
            state.visualDeg[idx] += 90;
          }
          state.elapsedSec = Math.max(0, Number(saved.elapsedSec) || 0);
          state.startedAtMs -= state.elapsedSec * 1000;
          state.solvedVerification = check;
        }
      }
    }
  }

  function startDaily() {
    state.mode = 'daily';
    state.activeDate = todayUtc;
    state.customSize = null;
    loadPuzzleIntoState(generateDailyPuzzle(todayUtc));
    renderAll();
  }

  function startArchiveDate(dateStr, customSize = null) {
    if (!isValidDateStr(dateStr)) return;
    state.mode = 'archive';
    state.activeDate = dateStr;
    state.customSize = customSize;
    loadPuzzleIntoState(generateDailyPuzzle(dateStr, { size: customSize }));
    renderAll();
  }

  function startTutorial(stageIdx = 0) {
    state.mode = 'tutorial';
    state.tutorialIdx = Math.max(0, Math.min(tutorialStages.length - 1, stageIdx));
    const st = tutorialStages[state.tutorialIdx];
    loadPuzzleIntoState({
      dateStr: todayUtc,
      puzzleNumber: 0,
      isWeekend: false,
      size: st.size,
      par: st.par,
      cells: st.cells.map((c) => ({ ...c })),
      tutorialStage: st,
    });
    renderAll();
  }

  function recordDailyCompletion(verification) {
    const dStr = verification.dateStr;
    const prev = state.ledger.solves[dStr];
    const isFirstToday = !prev;

    if (isFirstToday) {
      const latest = state.ledger.lastSolvedDate;
      if (!latest || dStr > latest) {
        state.ledger.currentStreak = latest === addUtcDays(dStr, -1) ? state.ledger.currentStreak + 1 : 1;
        state.ledger.lastSolvedDate = dStr;
      }
      // A replay on an older post can bridge locally saved dates without rewinding the latest streak.
      let localRun = 0;
      for (let date = state.ledger.lastSolvedDate; date === dStr || state.ledger.solves[date]; date = addUtcDays(date, -1)) localRun++;
      state.ledger.currentStreak = Math.max(state.ledger.currentStreak, localRun);
      state.ledger.maxStreak = Math.max(state.ledger.maxStreak, state.ledger.currentStreak);
    }

    if (!prev || verification.moveCount < prev.moveCount) {
      state.ledger.solves[dStr] = {
        moveCount: verification.moveCount,
        par: verification.par,
        moves: state.moves.map((m) => ({ r: m.r, c: m.c })),
        elapsedSec: state.elapsedSec,
      };
    }
    saveLedger(ledgerKey, state.ledger);

    postToDevvit({
      type: 'SR_SUBMIT_SOLVE',
      dateStr: dStr,
      moves: state.moves.map((m) => ({ r: m.r, c: m.c })),
      elapsedMs: Math.max(1000, state.elapsedSec * 1000),
      lang: state.lang,
    });
  }

  function handleCellClick(idx) {
    const { puzzle } = state;
    if (!puzzle) return;
    const cell = puzzle.cells[idx];
    state.inspectedIdx = idx;
    state.hintCell = null;

    if (!isRotatableCell(cell)) {
      audio.playLockedThud();
      updateBoardAndStatusOnly();
      return;
    }

    const simBefore = simulateBoard(puzzle, state.rots);
    if (simBefore.allReceiversLocked) {
      return;
    }

    state.rots[idx] = (state.rots[idx] + 1) & 3;
    state.visualDeg[idx] += 90;
    state.moves.push({ r: cell.r, c: cell.c });

    const simAfter = simulateBoard(puzzle, state.rots);
    const prevActiveCount = simBefore.lockedReceivers + simBefore.energizedGates;
    const nextActiveCount = simAfter.lockedReceivers + simAfter.energizedGates;

    if (simAfter.allReceiversLocked) {
      const isPar = state.moves.length <= puzzle.par;
      audio.playSolveChord(isPar);

      if (state.mode !== 'tutorial') {
        const cleanMoves = state.moves.map((m) => ({ r: m.r, c: m.c }));
        const ver = verifySolutionReplay(puzzle.dateStr, cleanMoves, { puzzle });
        if (ver.valid) {
          state.solvedVerification = ver;
          if (state.mode === 'daily') {
            recordDailyCompletion(ver);
          }
        }
      }
      renderAll();
    } else {
      audio.playRotaryClick(nextActiveCount - prevActiveCount);
      updateBoardAndStatusOnly();
    }
  }

  function handleUndo() {
    if (state.moves.length === 0) return;
    const last = state.moves.pop();
    const idx = last.r * state.puzzle.size + last.c;
    state.rots[idx] = (state.rots[idx] + 3) & 3;
    state.visualDeg[idx] -= 90;
    state.solvedVerification = null;
    state.hintCell = null;
    audio.playUndoClick();
    renderAll();
  }

  function handleReset() {
    if (!state.puzzle) return;
    state.rots = state.puzzle.cells.map((c) => c.rot & 3);
    state.visualDeg = state.puzzle.cells.map((c) => (c.rot & 3) * 90);
    state.moves = [];
    state.solvedVerification = null;
    state.startedAtMs = Date.now();
    state.elapsedSec = 0;
    state.hintCell = null;
    audio.playUndoClick();
    renderAll();
  }

  function handleHint() {
    if (!state.puzzle || state.mode === 'daily') return;
    const tempPuzzle = {
      ...state.puzzle,
      cells: state.puzzle.cells.map((c, idx) => ({ ...c, rot: state.rots[idx] })),
    };
    const sol = solvePuzzleBFS(tempPuzzle, { maxDepth: 12 });
    if (sol.solvable && sol.optimalMoves.length > 0) {
      state.hintCell = sol.optimalMoves[0];
      updateBoardAndStatusOnly();
    }
  }

  // Coordinate label helper (e.g., R2 -> B3)
  function coordCode(r, c) {
    return `${String.fromCharCode(65 + r)}${c + 1}`;
  }

  function describeInspectedCell(sim) {
    if (state.inspectedIdx === null || !state.puzzle) {
      if (sim.allReceiversLocked) {
        return state.moves.length <= state.puzzle.par
          ? t('statusSolvedPar')
          : t('statusSolvedOver');
      }
      return t('statusReady');
    }
    const cell = state.puzzle.cells[state.inspectedIdx];
    const cs = sim.cellStates[state.inspectedIdx];
    const loc = coordCode(cell.r, cell.c);

    if (cell.type === TILE_TYPES.EMPTY) {
      return `<code>${loc}</code> · ${t('inspEmpty')}`;
    }
    if (cell.type === TILE_TYPES.BLOCKER) {
      return `<code>${loc}</code> · ${t('statusLockedTile')}`;
    }
    const nameMap = {
      [TILE_TYPES.SOURCE]: t('modSource'),
      [TILE_TYPES.RELAY]: t('modRelay'),
      [TILE_TYPES.SPLITTER]: t('modSplitter'),
      [TILE_TYPES.INVERTER]: t('modInverter'),
      [TILE_TYPES.AND]: t('modAnd'),
      [TILE_TYPES.XOR]: t('modXor'),
      [TILE_TYPES.RECEIVER]: t('modReceiver'),
    };
    let statusTxt = cs.active ? t('inspActive') : t('inspIdle');
    if (cell.type === TILE_TYPES.RECEIVER) {
      const reqStr = cell.requiredPolarity === -1 ? t('polarityMinus') : t('polarityPlus');
      if (cs.locked) statusTxt = `${reqStr} · ${t('inspLocked')}`;
      else if (cs.wrongPolarity) statusTxt = t('inspMismatch');
      else statusTxt = `${reqStr} · ${t('inspIdle')}`;
    } else if (cs.phaseCancel) {
      statusTxt = t('inspCancel');
    } else if (cs.partialGate) {
      statusTxt = t('inspPartial');
    }
    return `<code>${loc} · ${nameMap[cell.type] || cell.type}</code> <span>${statusTxt}</span>`;
  }

  function renderModuleInnerSvg(cell, cs, deg) {
    const activeStroke = cs.active
      ? (cs.outFaces?.includes(-1) || (cell.type === TILE_TYPES.RECEIVER && cell.requiredPolarity === -1)
        ? '#38bdf8'
        : '#fbbf24')
      : '#94a3b8';

    if (cell.type === TILE_TYPES.BLOCKER) {
      return `
        <rect x="14" y="14" width="72" height="72" rx="12" fill="#181d25" stroke="#2d3542" stroke-width="2"/>
        <line x1="26" y1="36" x2="74" y2="36" stroke="#2c3440" stroke-width="3" stroke-linecap="round"/>
        <line x1="26" y1="50" x2="74" y2="50" stroke="#2c3440" stroke-width="3" stroke-linecap="round"/>
        <line x1="26" y1="64" x2="74" y2="64" stroke="#2c3440" stroke-width="3" stroke-linecap="round"/>
        <circle cx="23" cy="23" r="2.2" fill="#475569"/><circle cx="77" cy="23" r="2.2" fill="#475569"/>
        <circle cx="23" cy="77" r="2.2" fill="#475569"/><circle cx="77" cy="77" r="2.2" fill="#475569"/>
      `;
    }

    if (cell.type === TILE_TYPES.SOURCE) {
      const col = cell.polarity === -1 ? '#38bdf8' : '#fbbf24';
      const sym = cell.polarity === -1 ? '−' : '+';
      return `
        <rect x="11" y="11" width="78" height="78" rx="14" fill="#1b212b" stroke="${col}" stroke-opacity="0.65" stroke-width="2.2"/>
        <circle cx="21" cy="21" r="2" fill="#64748b"/><circle cx="79" cy="21" r="2" fill="#64748b"/>
        <circle cx="21" cy="79" r="2" fill="#64748b"/><circle cx="79" cy="79" r="2" fill="#64748b"/>
        <g style="transform-origin: 50px 50px; transform: rotate(${deg}deg)">
          <rect x="43" y="4" width="14" height="14" rx="3" fill="${col}"/>
          <line x1="50" y1="18" x2="50" y2="34" stroke="${col}" stroke-width="4" stroke-linecap="round"/>
        </g>
        <circle cx="50" cy="50" r="17" fill="#11161d" stroke="${col}" stroke-width="2.5"/>
        <text x="50" y="56" text-anchor="middle" fill="${col}" font-family="monospace" font-size="19" font-weight="800">${sym}</text>
      `;
    }

    if (cell.type === TILE_TYPES.RECEIVER) {
      const reqNeg = cell.requiredPolarity === -1;
      const baseCol = cs.locked
        ? '#10b981'
        : cs.wrongPolarity
          ? '#f97316'
          : reqNeg
            ? '#38bdf8'
            : '#fbbf24';
      const fillBg = cs.locked ? '#0d2922' : '#181e27';
      const label = cs.locked ? 'RX✓' : reqNeg ? 'RX−' : 'RX+';
      return `
        <rect x="11" y="11" width="78" height="78" rx="14" fill="${fillBg}" stroke="${baseCol}" stroke-width="${cs.locked ? '3' : '2'}"/>
        <circle cx="21" cy="21" r="2" fill="#64748b"/><circle cx="79" cy="21" r="2" fill="#64748b"/>
        <circle cx="21" cy="79" r="2" fill="#64748b"/><circle cx="79" cy="79" r="2" fill="#64748b"/>
        <g style="transform-origin: 50px 50px; transform: rotate(${deg}deg)">
          <path d="M 33 8 L 67 8 L 59 24 L 41 24 Z" fill="${baseCol}" fill-opacity="0.28" stroke="${baseCol}" stroke-width="2"/>
        </g>
        <rect x="27" y="36" width="46" height="28" rx="7" fill="#0f141b" stroke="${baseCol}" stroke-width="1.8"/>
        <text x="50" y="54" text-anchor="middle" fill="${baseCol}" font-family="monospace" font-size="13.5" font-weight="800">${label}</text>
      `;
    }

    // Rotatable keycap base
    let innerGlyph = '';
    if (cell.type === TILE_TYPES.RELAY) {
      innerGlyph = `
        <rect x="44" y="4" width="12" height="9" rx="2" fill="#d97706"/>
        <rect x="87" y="44" width="9" height="12" rx="2" fill="#d97706"/>
        <path d="M 50 12 Q 50 50 88 50" fill="none" stroke="${activeStroke}" stroke-width="6" stroke-linecap="round"/>
        <line x1="34" y1="66" x2="66" y2="34" stroke="#cbd5e1" stroke-opacity="0.45" stroke-width="2.2" stroke-linecap="round"/>
      `;
    } else if (cell.type === TILE_TYPES.SPLITTER) {
      innerGlyph = `
        <rect x="43" y="87" width="14" height="9" rx="2" fill="#d97706"/>
        <rect x="4" y="44" width="9" height="12" rx="2" fill="${activeStroke}"/>
        <rect x="87" y="44" width="9" height="12" rx="2" fill="${activeStroke}"/>
        <line x1="50" y1="88" x2="50" y2="50" stroke="${activeStroke}" stroke-width="5.5" stroke-linecap="round"/>
        <line x1="12" y1="50" x2="88" y2="50" stroke="${activeStroke}" stroke-width="5.5" stroke-linecap="round"/>
        <polygon points="50,64 43,75 57,75" fill="#fbbf24"/>
      `;
    } else if (cell.type === TILE_TYPES.INVERTER) {
      const outCol = cs.outFaces?.[cell.rot & 3] === -1 ? '#38bdf8' : cs.active ? '#fbbf24' : '#94a3b8';
      innerGlyph = `
        <rect x="43" y="87" width="14" height="9" rx="2" fill="#d97706"/>
        <rect x="44" y="4" width="12" height="9" rx="2" fill="#38bdf8"/>
        <line x1="50" y1="88" x2="50" y2="66" stroke="${activeStroke}" stroke-width="4.5"/>
        <polygon points="50,34 33,64 67,64" fill="#141922" stroke="${outCol}" stroke-width="3"/>
        <circle cx="50" cy="25" r="6.5" fill="#141922" stroke="#38bdf8" stroke-width="2.8"/>
        <line x1="50" y1="18" x2="50" y2="10" stroke="${outCol}" stroke-width="4.5"/>
      `;
    } else if (cell.type === TILE_TYPES.AND || cell.type === TILE_TYPES.XOR) {
      const r = state.rots[cs.idx] & 3;
      const inASig = cs.inFaces ? cs.inFaces[(r + 2) & 3] : 0;
      const inBSig = cs.inFaces ? cs.inFaces[(r + 3) & 3] : 0;
      const colA = inASig === -1 ? '#38bdf8' : inASig === 1 ? '#fbbf24' : '#64748b';
      const colB = inBSig === -1 ? '#38bdf8' : inBSig === 1 ? '#fbbf24' : '#64748b';
      const bodyStroke = cs.phaseCancel
        ? '#f97316'
        : cs.active
          ? '#10b981'
          : '#94a3b8';
      const sym = cell.type === TILE_TYPES.AND ? '&amp;' : '⊕';

      innerGlyph = `
        <rect x="43" y="87" width="14" height="9" rx="2" fill="${colA}"/>
        <rect x="4" y="43" width="9" height="14" rx="2" fill="${colB}"/>
        <rect x="44" y="4" width="12" height="9" rx="2" fill="${cs.active ? '#fbbf24' : '#64748b'}"/>
        <line x1="50" y1="88" x2="50" y2="68" stroke="${colA}" stroke-width="4"/>
        <path d="M 12 50 L 32 50" stroke="${colB}" stroke-width="4"/>
        <line x1="50" y1="26" x2="50" y2="10" stroke="${cs.active ? '#fbbf24' : '#64748b'}" stroke-width="4.5"/>
        <path d="M 30 68 L 70 68 L 70 46 A 20 20 0 0 0 30 46 Z" fill="#131821" stroke="${bodyStroke}" stroke-width="2.8"/>
        <g style="transform-origin: 50px 51px; transform: rotate(${-deg}deg)">
          <text x="50" y="57" text-anchor="middle" fill="${cs.active ? '#34d399' : '#e2e8f0'}" font-family="monospace" font-size="17" font-weight="800">${sym}</text>
        </g>
      `;
    }

    return `
      <rect x="9" y="9" width="82" height="82" rx="15" fill="#222934" stroke="${cs.active ? '#fbbf24' : '#384252'}" stroke-opacity="${cs.active ? '0.8' : '1'}" stroke-width="2"/>
      <g class="sr-rot-group" style="transform-origin: 50px 50px; transform: rotate(${deg}deg)">
        ${innerGlyph}
      </g>
    `;
  }

  function buildBoardSvg(sim) {
    const { puzzle } = state;
    const size = puzzle.size;
    const cellPx = 100;
    const pad = 22;
    const boardDim = size * cellPx + pad * 2;

    // Coordinate ticks along top & left
    const coordLabels = [];
    for (let i = 0; i < size; i++) {
      const cx = pad + i * cellPx + 50;
      const cy = pad + i * cellPx + 50;
      coordLabels.push(
        `<text x="${cx}" y="14" text-anchor="middle" fill="#64748b" font-family="monospace" font-size="11">${i + 1}</text>`
      );
      coordLabels.push(
        `<text x="10" y="${cy + 4}" text-anchor="middle" fill="#64748b" font-family="monospace" font-size="11">${String.fromCharCode(65 + i)}</text>`
      );
    }

    // Empty socket grid recesses
    const sockets = [];
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const x = pad + c * cellPx;
        const y = pad + r * cellPx;
        sockets.push(`
          <rect x="${x + 6}" y="${y + 6}" width="88" height="88" rx="14" fill="#171c24" stroke="#232a35" stroke-width="1.4"/>
          <circle cx="${x + 50}" cy="${y + 50}" r="3" fill="#232b36"/>
        `);
      }
    }

    // Active optical laser beams (rendered beneath module caps so beams enter/exit ports cleanly)
    const beamMarkup = sim.beams
      .map((b) => {
        const x1 = pad + b.c1 * cellPx + 50;
        const y1 = pad + b.r1 * cellPx + 50;
        const x2 = pad + b.c2 * cellPx + 50;
        const y2 = pad + b.r2 * cellPx + 50;
        const glowCol = b.polarity === -1 ? 'rgba(56, 189, 248, 0.30)' : 'rgba(245, 158, 11, 0.30)';
        const coreCol = b.polarity === -1 ? '#38bdf8' : '#fbbf24';
        return `
          <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${glowCol}" stroke-width="11" stroke-linecap="round"/>
          <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${coreCol}" stroke-width="3.4" stroke-linecap="round"/>
          <line class="sr-beam-pulse" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#ffffff" stroke-opacity="0.7" stroke-width="1.8" stroke-dasharray="4 10" stroke-linecap="round"/>
        `;
      })
      .join('');

    // Tutorial / Hint highlight rings
    const highlights = [];
    const tutStage = puzzle.tutorialStage;
    if (tutStage && !sim.allReceiversLocked) {
      for (const hc of tutStage.highlightCells) {
        const hx = pad + hc.c * cellPx;
        const hy = pad + hc.r * cellPx;
        highlights.push(
          `<rect class="sr-tut-ring" x="${hx + 5}" y="${hy + 5}" width="90" height="90" rx="16" fill="none" stroke="#fbbf24"/>`
        );
      }
    }
    if (state.hintCell) {
      const hx = pad + state.hintCell.c * cellPx;
      const hy = pad + state.hintCell.r * cellPx;
      highlights.push(
        `<rect class="sr-tut-ring" x="${hx + 5}" y="${hy + 5}" width="90" height="90" rx="16" fill="none" stroke="#34d399"/>`
      );
    }

    // Hardware module caps
    const modules = puzzle.cells
      .map((cell, idx) => {
        const x = pad + cell.c * cellPx;
        const y = pad + cell.r * cellPx;
        const cs = sim.cellStates[idx];
        const cls = isRotatableCell(cell) ? 'sr-cell-hit' : 'sr-cell-fixed';
        const inner =
          cell.type === TILE_TYPES.EMPTY
            ? ''
            : renderModuleInnerSvg(cell, cs, state.visualDeg[idx]);
        return `
          <g class="${cls}" data-cell-idx="${idx}" transform="translate(${x}, ${y})">
            <rect x="0" y="0" width="100" height="100" fill="transparent"/>
            ${inner}
          </g>
        `;
      })
      .join('');

    return `
      <svg class="sr-board-svg" viewBox="0 0 ${boardDim} ${boardDim}" role="img" aria-label="Signal Relay Circuit Matrix">
        ${coordLabels.join('')}
        ${sockets.join('')}
        ${beamMarkup}
        ${modules}
        ${highlights.join('')}
      </svg>
    `;
  }

  function renderSideColumn(sim) {
    if (state.mode === 'archive') {
      const recentDates = [];
      for (let d = 0; d < 12; d++) {
        recentDates.push(addUtcDays(todayUtc, -d));
      }
      const pills = recentDates
        .map((dStr) => {
          const solved = state.ledger.solves[dStr];
          const p = generateDailyPuzzle(dStr);
          const activeCls = dStr === state.activeDate && !state.customSize ? 'active' : '';
          const mark = solved ? `✓ ${solved.moveCount}/${solved.par}` : `${p.size}×${p.size} · Par ${p.par}`;
          return `
            <button type="button" class="sr-date-pill ${activeCls}" data-archive-date="${dStr}">
              <strong>${dStr.slice(5)}</strong>
              <small>${mark}</small>
            </button>
          `;
        })
        .join('');

      return `
        <div class="sr-card">
          <h2 class="sr-card-h">${t('archiveTitle')}</h2>
          <p style="margin:0 0 10px;font-size:12px;color:var(--ink-mid)">${t('archiveSub')}</p>
          <div class="sr-archive-pills">${pills}</div>
          <div class="sr-date-row">
            <input type="date" id="srDateInput" class="sr-date-input" value="${state.activeDate}" min="2026-01-01" max="2027-12-31" aria-label="${t('jumpDateLabel')}"/>
            <button type="button" class="sr-chip-btn" id="srLoadDateBtn">${t('loadDateBtn')}</button>
            <button type="button" class="sr-chip-btn" id="srRand5Btn">${t('random5Btn')}</button>
            <button type="button" class="sr-chip-btn" id="srRand6Btn">${t('random6Btn')}</button>
          </div>
        </div>
        ${renderLegendCard()}
      `;
    }

    if (state.mode === 'share' || (sim.allReceiversLocked && state.solvedVerification)) {
      const ver = state.solvedVerification;
      if (!ver) {
        return `
          <div class="sr-card">
            <h2 class="sr-card-h">${t('resultTitle')}</h2>
            <p style="margin:0;font-size:13px;color:var(--ink-mid)">${t('noResultYet')}</p>
          </div>
          ${renderLegendCard()}
        `;
      }
      const hist = buildMoveHistogram(ver.dateStr, ver.par, ver.moveCount);
      const shareText = formatShareCard(ver, {
        lang: state.lang,
        streak: Math.max(1, state.ledger.currentStreak),
        percentileTop: hist.percentileTop,
        includeStats: !redditHost,
      });
      const badgeText =
        ver.deltaFromPar <= 0
          ? t('resultParBadge')
          : ver.deltaFromPar <= 2
            ? t('resultCleanBadge')
            : t('resultLockedBadge');

      const histHtml = hist.buckets
        .map(
          (b) => `
          <div class="sr-hist-row">
            <span>${b.label}</span>
            <div class="sr-hist-track">
              <div class="sr-hist-fill ${b.isPlayerBucket ? 'you' : ''}" style="width:${Math.max(6, b.pct)}%"></div>
            </div>
            <span style="text-align:right">${b.pct}%</span>
          </div>
        `
        )
        .join('');

      const boardRows = state.devvitHost.topLeaderboard.map(({ rank, username, moveCount }) => {
        const name = String(username).replace(/[^A-Za-z0-9_-]/g, '');
        return `<li>${Number(rank)}. ${name} · ${Number(moveCount)} ${t('movesLabel')}</li>`;
      }).join('');
      const redditBtn = state.devvitHost.active && state.puzzle.dateStr === todayUtc
        ? `<button type="button" class="sr-key primary" id="srRedditPostBtn" style="width:100%;margin-top:8px">${t('redditCommentBtn')}</button>`
        : '';

      return `
        <div class="sr-card">
          <h2 class="sr-card-h">
            <span>${t('resultTitle')}</span>
            <span style="color:var(--emerald);font-weight:800">${badgeText}</span>
          </h2>
          <div class="sr-share-box" id="srShareTextBox">${shareText}</div>
          <button type="button" class="sr-key emerald" id="srCopyShareBtn" style="width:100%">📋 ${t('copyShareBtn')}</button>
          ${redditBtn}
          ${state.toastMsg ? `<div class="sr-toast">${state.toastMsg}</div>` : ''}
          ${redditHost
            ? (boardRows ? `<div class="sr-card-h">${t('leaderboardTitle')}</div><ul style="list-style:none;padding:0">${boardRows}</ul>` : '')
            : `          <div style="margin-top:14px">
            <div class="sr-card-h" style="margin-bottom:6px">
              <span>${t('histTitle')}</span>
              <span>Top ${hist.percentileTop}%</span>
            </div>
            <div class="sr-hist-rows">${histHtml}</div>
          </div>`}
          <div style="margin-top:12px;text-align:right">
            <button type="button" class="sr-chip-btn" id="srGoArchiveBtn">${t('playArchivePrompt')}</button>
          </div>
        </div>
        ${renderLegendCard()}
      `;
    }

    return renderLegendCard();
  }

  function renderLegendCard() {
    const items = [
      { sym: '+', col: '#fbbf24', name: t('modSource'), desc: t('modSourceDesc') },
      { sym: '∟', col: '#d97706', name: t('modRelay'), desc: t('modRelayDesc') },
      { sym: '⊤', col: '#fbbf24', name: t('modSplitter'), desc: t('modSplitterDesc') },
      { sym: '¬', col: '#38bdf8', name: t('modInverter'), desc: t('modInverterDesc') },
      { sym: '&amp;', col: '#34d399', name: t('modAnd'), desc: t('modAndDesc') },
      { sym: '⊕', col: '#38bdf8', name: t('modXor'), desc: t('modXorDesc') },
      { sym: 'RX', col: '#10b981', name: t('modReceiver'), desc: t('modReceiverDesc') },
    ];

    return `
      <div class="sr-card">
        <h2 class="sr-card-h">${t('legendTitle')}</h2>
        <div class="sr-legend-grid">
          ${items
            .map(
              (it) => `
            <div class="sr-legend-item">
              <div class="sr-legend-icon" style="color:${it.col};font-family:monospace;font-weight:800;font-size:15px">${it.sym}</div>
              <div>
                <div class="sr-legend-name">${it.name}</div>
                <div class="sr-legend-desc">${it.desc}</div>
              </div>
            </div>
          `
            )
            .join('')}
        </div>
      </div>
    `;
  }

  function bindBoardEvents() {
    const vp = rootEl.querySelector('#srBoardViewport');
    if (!vp) return;
    vp.querySelectorAll('[data-cell-idx]').forEach((el) => {
      el.addEventListener('click', () => {
        const idx = Number(el.getAttribute('data-cell-idx'));
        handleCellClick(idx);
      });
    });
  }

  function updateBoardAndStatusOnly() {
    const sim = simulateBoard(state.puzzle, state.rots);
    const vp = rootEl.querySelector('#srBoardViewport');
    if (vp) {
      // Update rotations & beam layer cleanly by re-rendering SVG (CSS transitions smooth transform changes, or full SVG update)
      vp.innerHTML = buildBoardSvg(sim);
      bindBoardEvents();
    }
    const movesEl = rootEl.querySelector('#srMetricMoves');
    if (movesEl) movesEl.textContent = `${state.moves.length} / ${state.puzzle.par}`;
    const rxEl = rootEl.querySelector('#srMetricRx');
    if (rxEl) rxEl.textContent = `${sim.lockedReceivers} / ${sim.totalReceivers}`;
    const inspEl = rootEl.querySelector('#srInspector');
    if (inspEl) inspEl.innerHTML = describeInspectedCell(sim);
    const undoBtn = rootEl.querySelector('#srUndoBtn');
    if (undoBtn) undoBtn.disabled = state.moves.length === 0;
  }

  function renderAll() {
    const { puzzle } = state;
    const sim = simulateBoard(puzzle, state.rots);
    const modeTag =
      state.mode === 'tutorial'
        ? t('tutorialTag')
        : state.mode === 'archive'
          ? t('practiceTag')
          : puzzle.size >= 6
            ? t('weekendTag')
            : t('weekdayTag');

    const tutStage = puzzle.tutorialStage;
    const tutorialBanner = tutStage
      ? `
      <div class="sr-Banner">
        <div>
          <strong>${state.lang === 'zh' ? tutStage.titleZh : tutStage.titleEn}</strong>
          <span>${state.lang === 'zh' ? tutStage.promptZh : tutStage.promptEn}</span>
        </div>
        ${
          sim.allReceiversLocked
            ? `<button type="button" class="sr-key emerald" id="srTutNextBtn" style="padding:7px 12px;white-space:nowrap">
                ${state.tutorialIdx < tutorialStages.length - 1 ? t('tutNextBtn') : t('tutFinishBtn')}
              </button>`
            : ''
        }
      </div>
    `
      : '';

    const fourthActionBtn =
      state.mode === 'archive'
        ? `<button type="button" class="sr-key" id="srHintBtn">💡 ${t('hintBtn')}</button>`
        : `<button type="button" class="sr-key ${sim.allReceiversLocked ? 'emerald' : 'primary'}" id="srQuickShareBtn">⚡ ${t('shareBtn')}</button>`;

    rootEl.innerHTML = `
      <div class="sr-shell">
        <header class="sr-topbar">
          <div class="sr-brand">
            <div class="sr-led-pill" aria-hidden="true"></div>
            <div>
              <div class="sr-brand-code">${t('brandCode')}</div>
              <div class="sr-title-row">
                <h1 class="sr-title">${t('title')}</h1>
                <span class="sr-issue-tag">#${puzzle.dateStr}</span>
              </div>
            </div>
          </div>

          <div class="sr-top-controls">
            <nav class="sr-tabs" aria-label="Game Modes">
              <button type="button" class="sr-tab ${state.mode === 'daily' ? 'active' : ''}" data-nav-mode="daily">${t('tabDaily')}</button>
              <button type="button" class="sr-tab ${state.mode === 'archive' ? 'active' : ''}" data-nav-mode="archive">${t('tabArchive')}</button>
              <button type="button" class="sr-tab ${state.mode === 'tutorial' ? 'active' : ''}" data-nav-mode="tutorial">${t('tabTutorial')}</button>
              <button type="button" class="sr-tab ${state.mode === 'share' ? 'active' : ''}" data-nav-mode="share">${t('tabShare')}</button>
            </nav>
            <button type="button" class="sr-chip-btn" id="srMuteToggle">${audio.isMuted() ? '🔇 ' + t('soundOff') : '🔊 ' + t('soundOn')}</button>
            <button type="button" class="sr-chip-btn" id="srLangToggle">${state.lang === 'zh' ? 'EN' : '中文'}</button>
          </div>
        </header>

        <main class="sr-console">
          <section class="sr-stage-col">
            <div class="sr-lcd-strip">
              <div class="sr-lcd-metric">
                <span class="sr-lcd-label">${t('movesLabel')} / ${t('parLabel')}</span>
                <span class="sr-lcd-val amber" id="srMetricMoves">${state.moves.length} / ${puzzle.par}</span>
              </div>
              <div class="sr-lcd-metric">
                <span class="sr-lcd-label">${t('rxLabel')}</span>
                <span class="sr-lcd-val ${sim.allReceiversLocked ? 'emerald' : 'cyan'}" id="srMetricRx">${sim.lockedReceivers} / ${sim.totalReceivers}</span>
              </div>
              <div class="sr-lcd-metric">
                <span class="sr-lcd-label">${t('streakLabel')}</span>
                <span class="sr-lcd-val">🔥 ${state.ledger.currentStreak}</span>
              </div>
              <div class="sr-lcd-metric">
                <span class="sr-lcd-label">${t('timeLabel')}</span>
                <span class="sr-lcd-val" id="srMetricTime">${state.elapsedSec}s</span>
              </div>
            </div>

            ${tutorialBanner}

            <div class="sr-board-frame ${sim.allReceiversLocked ? 'solved-glow' : ''}">
              <div class="sr-board-header">
                <span>MATRIX ${puzzle.size}×${puzzle.size} // UTC DETERMINISTIC</span>
                <span class="sr-mode-pill">${modeTag}</span>
              </div>
              <div class="sr-board-viewport" id="srBoardViewport">
                ${buildBoardSvg(sim)}
              </div>
            </div>

            <div class="sr-inspector" id="srInspector">
              ${describeInspectedCell(sim)}
            </div>

            <div class="sr-keybar">
              <button type="button" class="sr-key" id="srUndoBtn" ${state.moves.length === 0 ? 'disabled' : ''}>↶ ${t('undoBtn')}</button>
              <button type="button" class="sr-key" id="srResetBtn">↺ ${t('resetBtn')}</button>
              <button type="button" class="sr-key" id="srGuideQuickBtn">? ${t('tabTutorial')}</button>
              ${fourthActionBtn}
            </div>
          </section>

          <aside class="sr-side-col">
            ${renderSideColumn(sim)}
          </aside>
        </main>
      </div>
    `;

    bindBoardEvents();

    // Top navigation tabs
    rootEl.querySelectorAll('[data-nav-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const m = btn.getAttribute('data-nav-mode');
        if (m === 'daily') startDaily();
        else if (m === 'archive') startArchiveDate(state.activeDate);
        else if (m === 'tutorial') startTutorial(0);
        else if (m === 'share') {
          state.mode = 'share';
          renderAll();
        }
      });
    });

    rootEl.querySelector('#srMuteToggle')?.addEventListener('click', () => {
      audio.toggleMute();
      renderAll();
    });

    rootEl.querySelector('#srLangToggle')?.addEventListener('click', () => {
      state.lang = state.lang === 'zh' ? 'en' : 'zh';
      try {
        localStorage.setItem('sr_lang', state.lang);
      } catch {
        // ignore
      }
      renderAll();
    });

    rootEl.querySelector('#srUndoBtn')?.addEventListener('click', handleUndo);
    rootEl.querySelector('#srResetBtn')?.addEventListener('click', handleReset);
    rootEl.querySelector('#srGuideQuickBtn')?.addEventListener('click', () => startTutorial(0));
    rootEl.querySelector('#srHintBtn')?.addEventListener('click', handleHint);
    rootEl.querySelector('#srQuickShareBtn')?.addEventListener('click', () => {
      state.mode = 'share';
      renderAll();
    });

    rootEl.querySelector('#srTutNextBtn')?.addEventListener('click', () => {
      if (state.tutorialIdx < tutorialStages.length - 1) {
        startTutorial(state.tutorialIdx + 1);
      } else {
        startDaily();
      }
    });

    // Archive controls
    rootEl.querySelectorAll('[data-archive-date]').forEach((pill) => {
      pill.addEventListener('click', () => {
        startArchiveDate(pill.getAttribute('data-archive-date'));
      });
    });
    rootEl.querySelector('#srLoadDateBtn')?.addEventListener('click', () => {
      const val = rootEl.querySelector('#srDateInput')?.value;
      if (val && isValidDateStr(val)) startArchiveDate(val);
    });
    rootEl.querySelector('#srRand5Btn')?.addEventListener('click', () => {
      const offset = 30 + Math.floor(Math.random() * 320);
      startArchiveDate(addUtcDays('2026-11-29', offset), 5);
    });
    rootEl.querySelector('#srRand6Btn')?.addEventListener('click', () => {
      const offset = 30 + Math.floor(Math.random() * 320);
      startArchiveDate(addUtcDays('2026-11-29', offset), 6);
    });

    // Share card actions
    rootEl.querySelector('#srCopyShareBtn')?.addEventListener('click', async () => {
      const txt = rootEl.querySelector('#srShareTextBox')?.textContent || '';
      try {
        await navigator.clipboard.writeText(txt);
      } catch {
        const ta = document.createElement('textarea');
        ta.value = txt;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      state.toastMsg = t('copiedToast');
      renderAll();
    });

    rootEl.querySelector('#srRedditPostBtn')?.addEventListener('click', () => {
      postToDevvit({
        type: 'SR_SHARE_COMMENT',
        dateStr: state.puzzle.dateStr,
        moves: state.ledger.solves[state.puzzle.dateStr]?.moves,
        lang: state.lang,
      });
    });

    rootEl.querySelector('#srGoArchiveBtn')?.addEventListener('click', () => {
      startArchiveDate(addUtcDays(todayUtc, -1));
    });
  }

  // Live 1s timer while unsolved
  timerHandle = setInterval(() => {
    if (!state.puzzle) return;
    const sim = simulateBoard(state.puzzle, state.rots);
    if (!sim.allReceiversLocked) {
      state.elapsedSec = Math.floor((Date.now() - state.startedAtMs) / 1000);
      const tEl = rootEl.querySelector('#srMetricTime');
      if (tEl) tEl.textContent = `${state.elapsedSec}s`;
    }
  }, 1000);

  // Initialize Today's Daily Challenge & announce ready to optional Devvit host
  startDaily();
  postToDevvit({ type: 'SR_WEBVIEW_READY', dateStr: todayUtc });

  return {
    destroy: () => clearInterval(timerHandle),
    getState: () => state,
  };
}
