/**
 * Fast Line-of-Sight Compiled Evaluator & Exact Canonical-Order BFS Solver.
 *
 * Because `+90°` clockwise clicks on distinct tiles commute, any sequence of clicks
 * reduces to a click-count vector `c[0..M-1]` in `{0, 1, 2, 3}^M` with total cost
 * `sum(c[k])`. Exploring non-decreasing tile indices level-by-level via BFS finds
 * the provable global minimum click count (`par`) across all `4^M` board states.
 */

import {
  DC,
  DR,
  TILE_TYPES,
  evaluateComponentOutputs,
  isRotatableCell,
  oppDir,
} from './circuit.mjs';

const TYPE_CODES = Object.freeze({
  [TILE_TYPES.BLOCKER]: 1,
  [TILE_TYPES.SOURCE]: 2,
  [TILE_TYPES.RELAY]: 3,
  [TILE_TYPES.SPLITTER]: 4,
  [TILE_TYPES.INVERTER]: 5,
  [TILE_TYPES.AND]: 6,
  [TILE_TYPES.XOR]: 7,
  [TILE_TYPES.RECEIVER]: 8,
});

export function compileBoardEvaluator(puzzle) {
  const { size, cells } = puzzle;
  const total = size * size;

  const compCells = [];
  const cellToComp = new Int16Array(total).fill(-1);
  const rotatableCompIndices = [];
  const rotatableCellIndices = [];
  const receiverComps = [];

  for (let idx = 0; idx < total; idx++) {
    const cell = cells[idx];
    if (cell.type === TILE_TYPES.EMPTY) continue;
    const ci = compCells.length;
    cellToComp[idx] = ci;
    compCells.push(cell);
    if (isRotatableCell(cell)) {
      rotatableCompIndices.push(ci);
      rotatableCellIndices.push(idx);
    }
    if (cell.type === TILE_TYPES.RECEIVER) {
      receiverComps.push(ci);
    }
  }

  const numComp = compCells.length;
  const rayTarget = new Int16Array(numComp * 4).fill(-1);
  const baseRots = new Uint8Array(numComp);
  const rotsWork = new Uint8Array(numComp);
  const compPolarities = new Int8Array(numComp);
  const compTypes = new Array(numComp);
  const compTypeCode = new Uint8Array(numComp);

  for (let ci = 0; ci < numComp; ci++) {
    const cell = compCells[ci];
    baseRots[ci] = cell.rot & 3;
    rotsWork[ci] = baseRots[ci];
    compTypes[ci] = cell.type;
    compTypeCode[ci] = TYPE_CODES[cell.type] || 1;
    compPolarities[ci] = cell.type === TILE_TYPES.RECEIVER
      ? (cell.requiredPolarity || 1)
      : (cell.polarity || 1);

    const r0 = cell.r;
    const c0 = cell.c;
    for (let d = 0; d < 4; d++) {
      let r = r0 + DR[d];
      let c = c0 + DC[d];
      while (r >= 0 && r < size && c >= 0 && c < size) {
        const nextIdx = r * size + c;
        if (cellToComp[nextIdx] !== -1) {
          rayTarget[ci * 4 + d] = cellToComp[nextIdx];
          break;
        }
        r += DR[d];
        c += DC[d];
      }
    }
  }

  let currOut = new Int8Array(numComp * 4);
  let nextOut = new Int8Array(numComp * 4);
  const inBuf = new Int8Array(numComp * 4);
  const unstable = new Uint8Array(numComp * 4);
  const scratchIn = [0, 0, 0, 0];
  const scratchOut = [0, 0, 0, 0];
  const MAX_TICKS = 22;
  const STABLE_CHECK_START = 18;

  function isSolvedForClicks(clicksVec) {
    if (receiverComps.length === 0) return false;
    for (let ci = 0; ci < numComp; ci++) rotsWork[ci] = baseRots[ci];
    for (let k = 0; k < rotatableCompIndices.length; k++) {
      const ci = rotatableCompIndices[k];
      rotsWork[ci] = (baseRots[ci] + clicksVec[k]) & 3;
    }

    currOut.fill(0);
    unstable.fill(0);
    for (let ci = 0; ci < numComp; ci++) {
      if (compTypeCode[ci] === 2) {
        currOut[ci * 4 + rotsWork[ci]] = compPolarities[ci];
      }
    }

    let converged = false;
    for (let tick = 1; tick <= MAX_TICKS; tick++) {
      inBuf.fill(0);
      for (let ci = 0; ci < numComp; ci++) {
        const base = ci * 4;
        for (let d = 0; d < 4; d++) {
          const sig = currOut[base + d];
          if (sig !== 0) {
            const tgt = rayTarget[base + d];
            if (tgt !== -1) inBuf[tgt * 4 + oppDir(d)] = sig;
          }
        }
      }

      let changed = false;
      for (let ci = 0; ci < numComp; ci++) {
        const base = ci * 4;
        scratchIn[0] = inBuf[base];
        scratchIn[1] = inBuf[base + 1];
        scratchIn[2] = inBuf[base + 2];
        scratchIn[3] = inBuf[base + 3];

        evaluateComponentOutputs(
          compTypes[ci],
          rotsWork[ci],
          compPolarities[ci],
          scratchIn,
          scratchOut
        );

        for (let d = 0; d < 4; d++) {
          const nv = scratchOut[d];
          const pv = currOut[base + d];
          nextOut[base + d] = nv;
          if (nv !== pv) {
            changed = true;
            if (tick >= STABLE_CHECK_START) unstable[base + d] = 1;
          }
        }
      }

      const tmp = currOut;
      currOut = nextOut;
      nextOut = tmp;
      if (!changed) {
        converged = true;
        break;
      }
    }

    if (!converged) {
      for (let i = 0; i < currOut.length; i++) {
        if (unstable[i]) currOut[i] = 0;
      }
    }

    inBuf.fill(0);
    for (let ci = 0; ci < numComp; ci++) {
      const base = ci * 4;
      for (let d = 0; d < 4; d++) {
        const sig = currOut[base + d];
        if (sig !== 0) {
          const tgt = rayTarget[base + d];
          if (tgt !== -1) inBuf[tgt * 4 + oppDir(d)] = sig;
        }
      }
    }

    for (let i = 0; i < receiverComps.length; i++) {
      const rci = receiverComps[i];
      const reqFace = rotsWork[rci];
      if (inBuf[rci * 4 + reqFace] !== compPolarities[rci]) {
        return false;
      }
    }
    return true;
  }

  return {
    rotatableCount: rotatableCellIndices.length,
    rotatableCellIndices,
    receiverCount: receiverComps.length,
    isSolvedForClicks,
  };
}

/**
 * Exact canonical-order iterative-deepening / level-order BFS solver.
 * Guarantees finding the global minimum click count `par` across all `4^M` states.
 */
export function solvePuzzleBFS(puzzle, options = {}) {
  const evaluator = compileBoardEvaluator(puzzle);
  const M = evaluator.rotatableCount;
  const maxDepth = options.maxDepth ?? M * 3;
  const maxSolutionsAtMinDepth = options.maxSolutionsAtMinDepth ?? 4;

  const clicks = new Uint8Array(M);
  let statesEvaluated = 0;

  // Depth 0 check
  statesEvaluated++;
  if (evaluator.isSolvedForClicks(clicks)) {
    return {
      solvable: true,
      par: 0,
      optimalMoves: [],
      optimalSolutionCount: 1,
      statesEvaluated,
    };
  }

  const solutions = [];

  function searchDepth(remainingClicks, startTile) {
    if (remainingClicks === 0) {
      statesEvaluated++;
      if (evaluator.isSolvedForClicks(clicks)) {
        solutions.push(Uint8Array.from(clicks));
      }
      return;
    }

    // Prune if remaining tiles * 3 < remainingClicks
    if ((M - startTile) * 3 < remainingClicks) return;

    for (let k = startTile; k < M; k++) {
      const maxForTile = Math.min(3, remainingClicks);
      for (let c = 1; c <= maxForTile; c++) {
        clicks[k] = c;
        searchDepth(remainingClicks - c, k + 1);
        if (solutions.length >= maxSolutionsAtMinDepth) {
          clicks[k] = 0;
          return;
        }
      }
      clicks[k] = 0;
    }
  }

  for (let depth = 1; depth <= maxDepth; depth++) {
    searchDepth(depth, 0);
    if (solutions.length > 0) {
      const bestVec = solutions[0];
      const optimalMoves = [];
      for (let k = 0; k < M; k++) {
        const cellIdx = evaluator.rotatableCellIndices[k];
        const r = Math.floor(cellIdx / puzzle.size);
        const c = cellIdx % puzzle.size;
        for (let rep = 0; rep < bestVec[k]; rep++) {
          optimalMoves.push({ r, c });
        }
      }
      return {
        solvable: true,
        par: depth,
        optimalMoves,
        optimalClickVector: Array.from(bestVec),
        optimalSolutionCount: solutions.length,
        statesEvaluated,
      };
    }
  }

  return {
    solvable: false,
    par: null,
    optimalMoves: [],
    optimalSolutionCount: 0,
    statesEvaluated,
  };
}
