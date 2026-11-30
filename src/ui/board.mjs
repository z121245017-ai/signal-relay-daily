import { TILE_TYPES, isRotatableCell } from '../engine/circuit.mjs';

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
    const r = cs.rot;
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

export function renderCircuitBoard(puzzle, sim, visualDeg = null, hintCell = null) {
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
  if (hintCell) {
    const hx = pad + hintCell.c * cellPx;
    const hy = pad + hintCell.r * cellPx;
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
          : renderModuleInnerSvg(cell, cs, visualDeg?.[idx] ?? cs.rot * 90);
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
