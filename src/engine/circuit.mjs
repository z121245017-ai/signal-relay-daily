/**
 * Signal Relay Circuit Physics & Synchronous Fixed-Point Evaluator.
 *
 * Directions: 0 = North (-1, 0), 1 = East (0, +1), 2 = South (+1, 0), 3 = West (0, -1).
 * Polarities: +1 = Phase + (Amber), -1 = Phase - (Cyan Inverted), 0 = Off.
 */

export const DIR_N = 0;
export const DIR_E = 1;
export const DIR_S = 2;
export const DIR_W = 3;

export const DR = [-1, 0, 1, 0];
export const DC = [0, 1, 0, -1];

export const TILE_TYPES = Object.freeze({
  EMPTY: 'EMPTY',
  BLOCKER: 'BLOCKER',
  SOURCE: 'SOURCE',
  RELAY: 'RELAY',
  SPLITTER: 'SPLITTER',
  INVERTER: 'INVERTER',
  AND: 'AND',
  XOR: 'XOR',
  RECEIVER: 'RECEIVER',
});

export const ROTATABLE_TYPES = new Set([
  TILE_TYPES.RELAY,
  TILE_TYPES.SPLITTER,
  TILE_TYPES.INVERTER,
  TILE_TYPES.AND,
  TILE_TYPES.XOR,
]);

export function oppDir(d) {
  return (d + 2) & 3;
}

export function isRotatableCell(cell) {
  return Boolean(cell && cell.rotatable && ROTATABLE_TYPES.has(cell.type));
}

/**
 * Computes outgoing face emissions [N, E, S, W] for a single component given
 * its current rotation `rot` and incoming face signals `inFaces` [N, E, S, W].
 */
export function evaluateComponentOutputs(type, rot, polarity, inFaces, outFaces) {
  outFaces[0] = 0;
  outFaces[1] = 0;
  outFaces[2] = 0;
  outFaces[3] = 0;

  const r = rot & 3;
  switch (type) {
    case TILE_TYPES.SOURCE: {
      outFaces[r] = polarity || 1;
      break;
    }
    case TILE_TYPES.RELAY: {
      const fA = r;
      const fB = (r + 1) & 3;
      if (inFaces[fA] !== 0) outFaces[fB] = inFaces[fA];
      if (inFaces[fB] !== 0) outFaces[fA] = inFaces[fB];
      break;
    }
    case TILE_TYPES.SPLITTER: {
      const inBack = (r + 2) & 3;
      const sig = inFaces[inBack];
      if (sig !== 0) {
        outFaces[(r + 3) & 3] = sig;
        outFaces[(r + 1) & 3] = sig;
      }
      break;
    }
    case TILE_TYPES.INVERTER: {
      const inBack = (r + 2) & 3;
      const sig = inFaces[inBack];
      if (sig !== 0) {
        outFaces[r] = -sig;
      }
      break;
    }
    case TILE_TYPES.AND: {
      const inA = inFaces[(r + 2) & 3];
      const inB = inFaces[(r + 3) & 3];
      if (inA !== 0 && inA === inB) {
        outFaces[r] = inA;
      }
      break;
    }
    case TILE_TYPES.XOR: {
      const inA = inFaces[(r + 2) & 3];
      const inB = inFaces[(r + 3) & 3];
      if (inA !== 0 && inB === 0) {
        outFaces[r] = inA;
      } else if (inA === 0 && inB !== 0) {
        outFaces[r] = inB;
      } else if (inA !== 0 && inB !== 0 && inA !== inB) {
        outFaces[r] = 1;
      }
      break;
    }
    default:
      break;
  }
}

/**
 * Full visual & diagnostic board simulation.
 * @param {object} puzzle - { size, cells } where cells is length size*size
 * @param {number[]|Int8Array|Uint8Array} [rotsOverride] - optional array of length size*size
 */
export function simulateBoard(puzzle, rotsOverride = null) {
  const { size, cells } = puzzle;
  const total = size * size;
  const MAX_TICKS = 22;
  const STABLE_CHECK_START = 18;

  // Map non-empty component indices and precompute ray targets across empty cells
  const compIndices = [];
  const cellToComp = new Int16Array(total).fill(-1);
  for (let idx = 0; idx < total; idx++) {
    if (cells[idx].type !== TILE_TYPES.EMPTY) {
      cellToComp[idx] = compIndices.length;
      compIndices.push(idx);
    }
  }

  const numComp = compIndices.length;
  const rayTargetComp = new Int16Array(numComp * 4).fill(-1);
  const rayEndCell = new Int16Array(numComp * 4).fill(-1);

  for (let ci = 0; ci < numComp; ci++) {
    const cellIdx = compIndices[ci];
    const r0 = Math.floor(cellIdx / size);
    const c0 = cellIdx % size;
    for (let d = 0; d < 4; d++) {
      let r = r0 + DR[d];
      let c = c0 + DC[d];
      let lastValidIdx = cellIdx;
      let hitComp = -1;
      while (r >= 0 && r < size && c >= 0 && c < size) {
        const nextIdx = r * size + c;
        lastValidIdx = nextIdx;
        if (cellToComp[nextIdx] !== -1) {
          hitComp = cellToComp[nextIdx];
          break;
        }
        r += DR[d];
        c += DC[d];
      }
      rayTargetComp[ci * 4 + d] = hitComp;
      rayEndCell[ci * 4 + d] = lastValidIdx;
    }
  }

  let currOut = new Int8Array(numComp * 4);
  let nextOut = new Int8Array(numComp * 4);
  const inBuf = new Int8Array(numComp * 4);
  const unstableOut = new Uint8Array(numComp * 4);
  const scratchOut = [0, 0, 0, 0];
  const scratchIn = [0, 0, 0, 0];

  // Tick 0: initialize sources
  for (let ci = 0; ci < numComp; ci++) {
    const cell = cells[compIndices[ci]];
    if (cell.type === TILE_TYPES.SOURCE) {
      const rot = rotsOverride ? rotsOverride[compIndices[ci]] & 3 : cell.rot & 3;
      currOut[ci * 4 + rot] = cell.polarity || 1;
    }
  }

  let converged = false;
  for (let tick = 1; tick <= MAX_TICKS; tick++) {
    inBuf.fill(0);
    for (let ci = 0; ci < numComp; ci++) {
      for (let d = 0; d < 4; d++) {
        const sig = currOut[ci * 4 + d];
        if (sig !== 0) {
          const target = rayTargetComp[ci * 4 + d];
          if (target !== -1) {
            inBuf[target * 4 + oppDir(d)] = sig;
          }
        }
      }
    }

    let changed = false;
    for (let ci = 0; ci < numComp; ci++) {
      const cellIdx = compIndices[ci];
      const cell = cells[cellIdx];
      const rot = rotsOverride ? rotsOverride[cellIdx] & 3 : cell.rot & 3;
      scratchIn[0] = inBuf[ci * 4];
      scratchIn[1] = inBuf[ci * 4 + 1];
      scratchIn[2] = inBuf[ci * 4 + 2];
      scratchIn[3] = inBuf[ci * 4 + 3];

      evaluateComponentOutputs(cell.type, rot, cell.polarity || 1, scratchIn, scratchOut);

      for (let d = 0; d < 4; d++) {
        const nextVal = scratchOut[d];
        const prevVal = currOut[ci * 4 + d];
        nextOut[ci * 4 + d] = nextVal;
        if (nextVal !== prevVal) {
          changed = true;
          if (tick >= STABLE_CHECK_START) {
            unstableOut[ci * 4 + d] = 1;
          }
        }
      }
    }

    const swap = currOut;
    currOut = nextOut;
    nextOut = swap;

    if (!changed) {
      converged = true;
      break;
    }
  }

  // Zero out any oscillating unstable outputs so cyclic glitches cannot lock receivers
  if (!converged) {
    for (let i = 0; i < currOut.length; i++) {
      if (unstableOut[i]) currOut[i] = 0;
    }
  }

  // Final incoming face signals from steady currOut
  inBuf.fill(0);
  const beams = [];
  for (let ci = 0; ci < numComp; ci++) {
    const fromIdx = compIndices[ci];
    const r1 = Math.floor(fromIdx / size);
    const c1 = fromIdx % size;
    for (let d = 0; d < 4; d++) {
      const sig = currOut[ci * 4 + d];
      if (sig === 0) continue;
      const target = rayTargetComp[ci * 4 + d];
      const endIdx = rayEndCell[ci * 4 + d];
      if (target !== -1) {
        inBuf[target * 4 + oppDir(d)] = sig;
      }
      if (endIdx !== fromIdx) {
        beams.push({
          fromIdx,
          toIdx: endIdx,
          r1,
          c1,
          r2: Math.floor(endIdx / size),
          c2: endIdx % size,
          dir: d,
          polarity: sig,
          terminatedAtComponent: target !== -1,
        });
      }
    }
  }

  const cellStates = new Array(total);
  let totalReceivers = 0;
  let lockedReceivers = 0;
  let energizedGates = 0;
  const telemetryNodes = [];

  for (let idx = 0; idx < total; idx++) {
    const cell = cells[idx];
    const rot = rotsOverride ? rotsOverride[idx] & 3 : cell.rot & 3;
    const ci = cellToComp[idx];
    if (ci === -1) {
      cellStates[idx] = { idx, type: TILE_TYPES.EMPTY, rot: 0, active: false };
      continue;
    }
    const inFaces = [
      inBuf[ci * 4],
      inBuf[ci * 4 + 1],
      inBuf[ci * 4 + 2],
      inBuf[ci * 4 + 3],
    ];
    const outFaces = [
      currOut[ci * 4],
      currOut[ci * 4 + 1],
      currOut[ci * 4 + 2],
      currOut[ci * 4 + 3],
    ];
    const emitting = outFaces.some((v) => v !== 0);
    let locked = false;
    let wrongPolarity = false;
    let phaseCancel = false;
    let partialGate = false;

    if (cell.type === TILE_TYPES.RECEIVER) {
      totalReceivers++;
      const incoming = inFaces[rot];
      const req = cell.requiredPolarity || 1;
      if (incoming === req) {
        locked = true;
        lockedReceivers++;
      } else if (incoming === -req) {
        wrongPolarity = true;
      }
      telemetryNodes.push({
        kind: 'RECEIVER',
        idx,
        status: locked ? 'LOCKED' : wrongPolarity ? 'PHASE_MISMATCH' : 'IDLE',
      });
    } else if (cell.type === TILE_TYPES.AND || cell.type === TILE_TYPES.XOR) {
      const inA = inFaces[(rot + 2) & 3];
      const inB = inFaces[(rot + 3) & 3];
      if (emitting) {
        energizedGates++;
      } else if (cell.type === TILE_TYPES.XOR && inA !== 0 && inA === inB) {
        phaseCancel = true;
      } else if (inA !== 0 || inB !== 0) {
        partialGate = true;
      }
      telemetryNodes.push({
        kind: cell.type,
        idx,
        status: emitting ? 'LOCKED' : phaseCancel || partialGate ? 'PARTIAL' : 'IDLE',
      });
    } else if (cell.type === TILE_TYPES.INVERTER || cell.type === TILE_TYPES.SPLITTER) {
      if (emitting) energizedGates++;
    }

    cellStates[idx] = {
      idx,
      type: cell.type,
      rot,
      inFaces,
      outFaces,
      active: emitting || locked,
      locked,
      wrongPolarity,
      phaseCancel,
      partialGate,
    };
  }

  return {
    converged,
    beams,
    cellStates,
    totalReceivers,
    lockedReceivers,
    energizedGates,
    allReceiversLocked: totalReceivers > 0 && lockedReceivers === totalReceivers,
    telemetryNodes,
  };
}
