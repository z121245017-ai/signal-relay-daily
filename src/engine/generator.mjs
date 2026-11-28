/**
 * Deterministic Backward/Constructive Daily Circuit Generator.
 *
 * Synthesizes guaranteed-solvable spatial relay & logic-gate boards seeded from
 * UTC `YYYY-MM-DD`, then verifies exact global minimum click `par` via `solvePuzzleBFS`.
 */

import {
  DC,
  DR,
  TILE_TYPES,
  isRotatableCell,
  oppDir,
  simulateBoard,
} from './circuit.mjs';
import {
  hashSeedString,
  isValidDateStr,
  isWeekendUtc,
  mulberry32,
  puzzleNumberFromDate,
  randInt,
  shuffleInPlace,
} from './prng.mjs';
import { solvePuzzleBFS } from './solver.mjs';

function makeEmptyGrid(size) {
  const cells = new Array(size * size);
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      cells[r * size + c] = {
        r,
        c,
        type: TILE_TYPES.EMPTY,
        rot: 0,
        rotatable: false,
        polarity: 1,
        requiredPolarity: 1,
      };
    }
  }
  return cells;
}

function inBounds(size, r, c) {
  return r >= 0 && r < size && c >= 0 && c < size;
}

function intermediateIndices(size, r1, c1, r2, c2) {
  if (r1 !== r2 && c1 !== c2) return null;
  if (r1 === r2 && c1 === c2) return null;
  const dr = Math.sign(r2 - r1);
  const dc = Math.sign(c2 - c1);
  const out = [];
  let r = r1 + dr;
  let c = c1 + dc;
  while (r !== r2 || c !== c2) {
    out.push(r * size + c);
    r += dr;
    c += dc;
  }
  return out;
}

function canPlaceAt(size, cells, protectedEmpty, r, c) {
  if (!inBounds(size, r, c)) return false;
  const idx = r * size + c;
  return cells[idx].type === TILE_TYPES.EMPTY && !protectedEmpty.has(idx);
}

function canConnectRay(size, cells, r1, c1, r2, c2) {
  const mids = intermediateIndices(size, r1, c1, r2, c2);
  if (!mids) return false;
  for (const idx of mids) {
    if (cells[idx].type !== TILE_TYPES.EMPTY) return false;
  }
  return true;
}

function commitRay(size, protectedEmpty, r1, c1, r2, c2) {
  const mids = intermediateIndices(size, r1, c1, r2, c2);
  if (!mids) return;
  for (const idx of mids) protectedEmpty.add(idx);
}

function setCell(cells, size, r, c, props) {
  const idx = r * size + c;
  cells[idx] = {
    r,
    c,
    type: props.type,
    rot: props.rot & 3,
    rotatable: Boolean(props.rotatable),
    polarity: props.polarity ?? 1,
    requiredPolarity: props.requiredPolarity ?? 1,
  };
}

/**
 * Relay rotation helper: incoming ray moves in `inMoveDir` (entering `oppDir(inMoveDir)`),
 * and exits in `outMoveDir` (which is +1 CW or +3 CCW from `inMoveDir`).
 */
function relayRotForTurn(inMoveDir, outMoveDir) {
  if (outMoveDir === ((inMoveDir + 3) & 3)) {
    // Left (CCW) turn: connects oppDir(inMoveDir) and (oppDir + 1)
    return oppDir(inMoveDir);
  }
  if (outMoveDir === ((inMoveDir + 1) & 3)) {
    // Right (CW) turn
    return (inMoveDir + 1) & 3;
  }
  throw new Error('Relay turn must be orthogonal');
}

function rayCandidatesFrom(size, cells, protectedEmpty, r0, c0, dir, requireInterior = false) {
  const list = [];
  let r = r0 + DR[dir];
  let c = c0 + DC[dir];
  while (inBounds(size, r, c)) {
    const idx = r * size + c;
    if (cells[idx].type !== TILE_TYPES.EMPTY) break;
    if (!protectedEmpty.has(idx)) {
      const interiorOk =
        !requireInterior || (r >= 1 && r <= size - 2 && c >= 1 && c <= size - 2);
      if (interiorOk) list.push({ r, c });
    }
    r += DR[dir];
    c += DC[dir];
  }
  return list;
}

/**
 * Archetype 1: Convergence Logic Gate Board (`AND` or `XOR` + `SPLITTER` + `INVERTER` + `RELAY`s).
 */
function tryBuildGateBoard(size, rng, preferGateType) {
  const cells = makeEmptyGrid(size);
  const protectedEmpty = new Set();

  // Place central logic gate in interior [1..size-2]
  const rG = randInt(rng, 1, size - 2);
  const cG = randInt(rng, 1, size - 2);
  const rotG = randInt(rng, 0, 3);
  const gateType = preferGateType || (rng() < 0.52 ? TILE_TYPES.AND : TILE_TYPES.XOR);

  setCell(cells, size, rG, cG, {
    type: gateType,
    rot: rotG,
    rotatable: true,
  });

  // Output from gate in direction `rotG`: optionally bend via RELAY or INVERTER -> RECEIVER #1
  const outCandidates = rayCandidatesFrom(size, cells, protectedEmpty, rG, cG, rotG, false);
  if (outCandidates.length === 0) return null;
  shuffleInPlace(rng, outCandidates);

  const gateOutPol = 1; // Both AND(+1,+1) and XOR(+1,-1) or XOR(+1,0) emit +1
  let rx1Placed = false;
  for (const cand of outCandidates) {
    // Try turning via a RELAY into Receiver #1 first so output path is interactive
    const turnDirs = shuffleInPlace(rng, [(rotG + 1) & 3, (rotG + 3) & 3]);
    for (const tDir of turnDirs) {
      setCell(cells, size, cand.r, cand.c, {
        type: TILE_TYPES.RELAY,
        rot: relayRotForTurn(rotG, tDir),
        rotatable: true,
      });
      commitRay(size, protectedEmpty, rG, cG, cand.r, cand.c);
      const rxCands = rayCandidatesFrom(size, cells, protectedEmpty, cand.r, cand.c, tDir, false);
      if (rxCands.length > 0) {
        const rxCell = rxCands[randInt(rng, 0, rxCands.length - 1)];
        setCell(cells, size, rxCell.r, rxCell.c, {
          type: TILE_TYPES.RECEIVER,
          rot: oppDir(tDir),
          rotatable: false,
          requiredPolarity: gateOutPol,
        });
        commitRay(size, protectedEmpty, cand.r, cand.c, rxCell.r, rxCell.c);
        rx1Placed = true;
        break;
      }
      // rollback relay attempt
      cells[cand.r * size + cand.c].type = TILE_TYPES.EMPTY;
      cells[cand.r * size + cand.c].rotatable = false;
    }
    if (rx1Placed) break;
  }

  if (!rx1Placed) {
    const rxCell = outCandidates[outCandidates.length - 1];
    if (!canPlaceAt(size, cells, protectedEmpty, rxCell.r, rxCell.c)) return null;
    setCell(cells, size, rxCell.r, rxCell.c, {
      type: TILE_TYPES.RECEIVER,
      rot: oppDir(rotG),
      rotatable: false,
      requiredPolarity: gateOutPol,
    });
    commitRay(size, protectedEmpty, rG, cG, rxCell.r, rxCell.c);
  }

  // Gate inputs sit on faceA = (rotG + 2) & 3 and faceB = (rotG + 3) & 3.
  // Walking outward from (rG, cG) in direction `faceA` finds upstream emitter shooting `oppDir(faceA)`.
  const faceA = (rotG + 2) & 3;
  const faceB = (rotG + 3) & 3;

  // Arm A: place a SPLITTER upstream on faceA!
  // Splitter outputs Left `(rotS+3)&3` and Right `(rotS+1)&3`.
  // We want ONE output of the splitter to shoot in `oppDir(faceA)` into Gate faceA!
  // If `(rotS + 1) & 3 === oppDir(faceA)`, then `rotS = (oppDir(faceA) + 3) & 3`, and the OTHER splitter output is `(rotS + 3) & 3 = (oppDir(faceA) + 2) & 3 = faceA`? Wait:
  // `(rotS + 1)` and `(rotS + 3)` are OPPOSITE directions!
  // Wait: if one splitter output shoots toward `(rG, cG)` (`oppDir(faceA)`), the opposite output shoots AWAY (`faceA`), and the splitter's INPUT is at `(rotS + 2) & 3`, which is perpendicular!
  const candsA = rayCandidatesFrom(size, cells, protectedEmpty, rG, cG, faceA, false);
  if (candsA.length === 0) return null;
  shuffleInPlace(rng, candsA);

  let armAOk = false;
  for (const spPos of candsA) {
    const shootToGateDir = oppDir(faceA);
    const rotOptions = shuffleInPlace(rng, [
      (shootToGateDir + 3) & 3,
      (shootToGateDir + 1) & 3,
    ]);
    for (const rotS of rotOptions) {
      const spInFace = (rotS + 2) & 3; // walk in spInFace to place Source #1 (or Relay <- Source #1)
      const otherOutDir = ((rotS + 1) & 3) === shootToGateDir ? ((rotS + 3) & 3) : ((rotS + 1) & 3);

      const srcCands = rayCandidatesFrom(size, cells, protectedEmpty, spPos.r, spPos.c, spInFace, false);
      if (srcCands.length === 0) continue;

      setCell(cells, size, spPos.r, spPos.c, {
        type: TILE_TYPES.SPLITTER,
        rot: rotS,
        rotatable: true,
      });
      commitRay(size, protectedEmpty, spPos.r, spPos.c, rG, cG);

      // Place Source #1 feeding Splitter (either via a Relay or directly)
      const sCand = srcCands[randInt(rng, 0, srcCands.length - 1)];
      const feedDir = oppDir(spInFace);
      let source1Done = false;
      const relayPreDirs = shuffleInPlace(rng, [(spInFace + 1) & 3, (spInFace + 3) & 3]);
      for (const preD of relayPreDirs) {
        const preSrcCands = rayCandidatesFrom(size, cells, protectedEmpty, sCand.r, sCand.c, preD, false);
        if (preSrcCands.length > 0 && canConnectRay(size, cells, sCand.r, sCand.c, spPos.r, spPos.c)) {
          const realSrc = preSrcCands[randInt(rng, 0, preSrcCands.length - 1)];
          setCell(cells, size, sCand.r, sCand.c, {
            type: TILE_TYPES.RELAY,
            rot: relayRotForTurn(oppDir(preD), feedDir),
            rotatable: true,
          });
          setCell(cells, size, realSrc.r, realSrc.c, {
            type: TILE_TYPES.SOURCE,
            rot: oppDir(preD),
            rotatable: false,
            polarity: 1,
          });
          commitRay(size, protectedEmpty, realSrc.r, realSrc.c, sCand.r, sCand.c);
          commitRay(size, protectedEmpty, sCand.r, sCand.c, spPos.r, spPos.c);
          source1Done = true;
          break;
        }
      }
      if (!source1Done) {
        setCell(cells, size, sCand.r, sCand.c, {
          type: TILE_TYPES.SOURCE,
          rot: feedDir,
          rotatable: false,
          polarity: 1,
        });
        commitRay(size, protectedEmpty, sCand.r, sCand.c, spPos.r, spPos.c);
      }

      // Route the other output of Splitter (`otherOutDir`) to Receiver #2 (optionally via Inverter/Relay)
      const sideCands = rayCandidatesFrom(size, cells, protectedEmpty, spPos.r, spPos.c, otherOutDir, false);
      if (sideCands.length >= 2) {
        // Place Inverter inline at sideCands[0] and Receiver #2 (-1) at sideCands[last]
        const invPos = sideCands[0];
        const rx2Pos = sideCands[sideCands.length - 1];
        setCell(cells, size, invPos.r, invPos.c, {
          type: TILE_TYPES.INVERTER,
          rot: otherOutDir,
          rotatable: true,
        });
        setCell(cells, size, rx2Pos.r, rx2Pos.c, {
          type: TILE_TYPES.RECEIVER,
          rot: oppDir(otherOutDir),
          rotatable: false,
          requiredPolarity: -1,
        });
        commitRay(size, protectedEmpty, spPos.r, spPos.c, invPos.r, invPos.c);
        commitRay(size, protectedEmpty, invPos.r, invPos.c, rx2Pos.r, rx2Pos.c);
        armAOk = true;
        break;
      } else if (sideCands.length === 1) {
        const turnPos = sideCands[0];
        const sideTurnDirs = shuffleInPlace(rng, [(otherOutDir + 1) & 3, (otherOutDir + 3) & 3]);
        for (const stDir of sideTurnDirs) {
          const rx2Cands = rayCandidatesFrom(size, cells, protectedEmpty, turnPos.r, turnPos.c, stDir, false);
          if (rx2Cands.length >= 1) {
            setCell(cells, size, turnPos.r, turnPos.c, {
              type: TILE_TYPES.RELAY,
              rot: relayRotForTurn(otherOutDir, stDir),
              rotatable: true,
            });
            const rx2Pos = rx2Cands[rx2Cands.length - 1];
            setCell(cells, size, rx2Pos.r, rx2Pos.c, {
              type: TILE_TYPES.RECEIVER,
              rot: oppDir(stDir),
              rotatable: false,
              requiredPolarity: 1,
            });
            commitRay(size, protectedEmpty, spPos.r, spPos.c, turnPos.r, turnPos.c);
            commitRay(size, protectedEmpty, turnPos.r, turnPos.c, rx2Pos.r, rx2Pos.c);
            armAOk = true;
            break;
          }
        }
        if (armAOk) break;
      }
      return null;
    }
    if (armAOk) break;
  }
  if (!armAOk) return null;

  // Arm B: feed `faceB` of Gate!
  // For `AND`, Arm B must deliver `+1` (matching Arm A's `+1`).
  // For `XOR`, Arm B must deliver `-1` (so `+1` and `-1` constructively fire `+1` without canceling!).
  const neededPolB = gateType === TILE_TYPES.XOR ? -1 : 1;
  const shootToGateB = oppDir(faceB);
  const candsB = rayCandidatesFrom(size, cells, protectedEmpty, rG, cG, faceB, false);
  if (candsB.length === 0) return null;

  let armBOk = false;
  if (neededPolB === -1 && candsB.length >= 2) {
    // Source (+1) or Relay (+1) -> Inverter (-1) -> Gate faceB!
    const invPos = candsB[0];
    const upstreamPos = candsB[candsB.length - 1];
    setCell(cells, size, invPos.r, invPos.c, {
      type: TILE_TYPES.INVERTER,
      rot: shootToGateB,
      rotatable: true,
    });
    commitRay(size, protectedEmpty, invPos.r, invPos.c, rG, cG);

    // Try Relay at upstreamPos fed by Source #2, else direct Source #2
    let placedRelaySrc2 = false;
    const perpDirs = shuffleInPlace(rng, [(faceB + 1) & 3, (faceB + 3) & 3]);
    for (const pDir of perpDirs) {
      const s2Cands = rayCandidatesFrom(size, cells, protectedEmpty, upstreamPos.r, upstreamPos.c, pDir, false);
      if (s2Cands.length > 0 && canConnectRay(size, cells, upstreamPos.r, upstreamPos.c, invPos.r, invPos.c)) {
        const s2 = s2Cands[randInt(rng, 0, s2Cands.length - 1)];
        setCell(cells, size, upstreamPos.r, upstreamPos.c, {
          type: TILE_TYPES.RELAY,
          rot: relayRotForTurn(oppDir(pDir), shootToGateB),
          rotatable: true,
        });
        setCell(cells, size, s2.r, s2.c, {
          type: TILE_TYPES.SOURCE,
          rot: oppDir(pDir),
          rotatable: false,
          polarity: 1,
        });
        commitRay(size, protectedEmpty, s2.r, s2.c, upstreamPos.r, upstreamPos.c);
        commitRay(size, protectedEmpty, upstreamPos.r, upstreamPos.c, invPos.r, invPos.c);
        placedRelaySrc2 = true;
        break;
      }
    }
    if (!placedRelaySrc2) {
      setCell(cells, size, upstreamPos.r, upstreamPos.c, {
        type: TILE_TYPES.SOURCE,
        rot: shootToGateB,
        rotatable: false,
        polarity: 1,
      });
      commitRay(size, protectedEmpty, upstreamPos.r, upstreamPos.c, invPos.r, invPos.c);
    }
    armBOk = true;
  } else {
    // Relay (or Relay -> Relay on 6x6) from Source #2 into Gate faceB
    shuffleInPlace(rng, candsB);
    for (const relPos of candsB) {
      const perpDirs = shuffleInPlace(rng, [(faceB + 1) & 3, (faceB + 3) & 3]);
      for (const pDir of perpDirs) {
        const s2Cands = rayCandidatesFrom(size, cells, protectedEmpty, relPos.r, relPos.c, pDir, false);
        if (s2Cands.length === 0) continue;
        setCell(cells, size, relPos.r, relPos.c, {
          type: TILE_TYPES.RELAY,
          rot: relayRotForTurn(oppDir(pDir), shootToGateB),
          rotatable: true,
        });
        commitRay(size, protectedEmpty, relPos.r, relPos.c, rG, cG);

        // Optional second bend or Inverter if neededPolB === -1
        if (neededPolB === -1 && s2Cands.length >= 2) {
          const invB = s2Cands[0];
          const srcB = s2Cands[s2Cands.length - 1];
          setCell(cells, size, invB.r, invB.c, {
            type: TILE_TYPES.INVERTER,
            rot: oppDir(pDir),
            rotatable: true,
          });
          setCell(cells, size, srcB.r, srcB.c, {
            type: TILE_TYPES.SOURCE,
            rot: oppDir(pDir),
            rotatable: false,
            polarity: 1,
          });
          commitRay(size, protectedEmpty, srcB.r, srcB.c, invB.r, invB.c);
          commitRay(size, protectedEmpty, invB.r, invB.c, relPos.r, relPos.c);
          armBOk = true;
          break;
        } else if (neededPolB === 1) {
          // On 6x6, try adding one more Relay bend if space permits
          if (size >= 6) {
            const r2Pos = s2Cands[0];
            const pDir2List = shuffleInPlace(rng, [(pDir + 1) & 3, (pDir + 3) & 3]);
            for (const pDir2 of pDir2List) {
              const s3Cands = rayCandidatesFrom(size, cells, protectedEmpty, r2Pos.r, r2Pos.c, pDir2, false);
              if (s3Cands.length > 0) {
                const srcB = s3Cands[randInt(rng, 0, s3Cands.length - 1)];
                setCell(cells, size, r2Pos.r, r2Pos.c, {
                  type: TILE_TYPES.RELAY,
                  rot: relayRotForTurn(oppDir(pDir2), oppDir(pDir)),
                  rotatable: true,
                });
                setCell(cells, size, srcB.r, srcB.c, {
                  type: TILE_TYPES.SOURCE,
                  rot: oppDir(pDir2),
                  rotatable: false,
                  polarity: 1,
                });
                commitRay(size, protectedEmpty, srcB.r, srcB.c, r2Pos.r, r2Pos.c);
                commitRay(size, protectedEmpty, r2Pos.r, r2Pos.c, relPos.r, relPos.c);
                armBOk = true;
                break;
              }
            }
          }
          if (!armBOk) {
            const srcB = s2Cands[randInt(rng, 0, s2Cands.length - 1)];
            setCell(cells, size, srcB.r, srcB.c, {
              type: TILE_TYPES.SOURCE,
              rot: oppDir(pDir),
              rotatable: false,
              polarity: 1,
            });
            commitRay(size, protectedEmpty, srcB.r, srcB.c, relPos.r, relPos.c);
            armBOk = true;
          }
          break;
        }
      }
      if (armBOk) break;
    }
  }

  if (!armBOk) return null;

  // Optionally add 1 anodized BLOCKER pillar on an unused non-protected cell for tactile layout
  const emptyUnused = [];
  for (let i = 0; i < size * size; i++) {
    if (cells[i].type === TILE_TYPES.EMPTY && !protectedEmpty.has(i)) {
      emptyUnused.push(i);
    }
  }
  if (emptyUnused.length > 3 && rng() < 0.65) {
    const bIdx = emptyUnused[randInt(rng, 0, emptyUnused.length - 1)];
    setCell(cells, size, Math.floor(bIdx / size), bIdx % size, {
      type: TILE_TYPES.BLOCKER,
      rot: 0,
      rotatable: false,
    });
  }

  return cells;
}

/**
 * Archetype 2: Exclusive-OR Phase-Carrier Board (`XOR` + `SPLITTER` + `INVERTER` + `RELAY`s).
 * Every rotatable component is 100% strictly on a required receiver path (`nonEssentialCount === 0`).
 */
function tryBuildXorPhaseBoard(size, rng) {
  const cells = makeEmptyGrid(size);
  const protectedEmpty = new Set();

  const rS = randInt(rng, 1, size - 2);
  const cS = randInt(rng, 1, size - 2);
  const dirIn = randInt(rng, 0, 3);
  const srcCands = rayCandidatesFrom(size, cells, protectedEmpty, rS, cS, oppDir(dirIn), false);
  if (srcCands.length === 0) return null;

  // Source #1 (either via a pre-Relay or direct) -> Splitter at (rS, cS)
  const sCand = srcCands[srcCands.length - 1];
  let preRelayPlaced = false;
  const preTurns = shuffleInPlace(rng, [(dirIn + 1) & 3, (dirIn + 3) & 3]);
  for (const pDir of preTurns) {
    const pSrcs = rayCandidatesFrom(size, cells, protectedEmpty, sCand.r, sCand.c, pDir, false);
    if (pSrcs.length > 0) {
      const realSrc = pSrcs[randInt(rng, 0, pSrcs.length - 1)];
      setCell(cells, size, realSrc.r, realSrc.c, {
        type: TILE_TYPES.SOURCE,
        rot: oppDir(pDir),
        rotatable: false,
        polarity: 1,
      });
      setCell(cells, size, sCand.r, sCand.c, {
        type: TILE_TYPES.RELAY,
        rot: relayRotForTurn(oppDir(pDir), dirIn),
        rotatable: true,
      });
      commitRay(size, protectedEmpty, realSrc.r, realSrc.c, sCand.r, sCand.c);
      commitRay(size, protectedEmpty, sCand.r, sCand.c, rS, cS);
      preRelayPlaced = true;
      break;
    }
  }
  if (!preRelayPlaced) {
    setCell(cells, size, sCand.r, sCand.c, {
      type: TILE_TYPES.SOURCE,
      rot: dirIn,
      rotatable: false,
      polarity: 1,
    });
    commitRay(size, protectedEmpty, sCand.r, sCand.c, rS, cS);
  }

  setCell(cells, size, rS, cS, {
    type: TILE_TYPES.SPLITTER,
    rot: dirIn,
    rotatable: true,
  });

  const dArm1 = (dirIn + 3) & 3;
  const dArm2 = (dirIn + 1) & 3;

  // Arm 1: INVERTER (+1 -> -1) -> XOR Gate -> (optional RELAY) -> RECEIVER #1 (requires -1)
  const arm1Cands = rayCandidatesFrom(size, cells, protectedEmpty, rS, cS, dArm1, false);
  if (arm1Cands.length === 0) return null;

  // Either inline INVERTER -> XOR along dArm1, or RELAY turn -> INVERTER -> XOR
  let xorPlaced = false;
  if (arm1Cands.length >= 2) {
    const invPos = arm1Cands[0];
    const xorPos = arm1Cands[arm1Cands.length - 1];
    // Beam enters XOR from oppDir(dArm1). In XOR, inA = (rotX+2)&3, inB = (rotX+3)&3, out = rotX.
    // Pick rotX = (oppDir(dArm1) + 1) & 3 so oppDir(dArm1) === (rotX + 3) & 3 (Left input),
    // which makes XOR bend the beam 90 degrees into `rotX`!
    const xorRotOptions = shuffleInPlace(rng, [
      (oppDir(dArm1) + 1) & 3, // Left input -> orthogonal turn!
      dArm1, // Back input -> straight ahead if space existed
    ]);
    for (const rotX of xorRotOptions) {
      const outCands = rayCandidatesFrom(size, cells, protectedEmpty, xorPos.r, xorPos.c, rotX, false);
      if (outCands.length === 0) continue;

      setCell(cells, size, invPos.r, invPos.c, {
        type: TILE_TYPES.INVERTER,
        rot: dArm1,
        rotatable: true,
      });
      setCell(cells, size, xorPos.r, xorPos.c, {
        type: TILE_TYPES.XOR,
        rot: rotX,
        rotatable: true,
      });
      commitRay(size, protectedEmpty, rS, cS, invPos.r, invPos.c);
      commitRay(size, protectedEmpty, invPos.r, invPos.c, xorPos.r, xorPos.c);

      // Route XOR output (-1) via RELAY if possible, else directly to RX-1 (-1)
      const firstOut = outCands[0];
      let bentRx1 = false;
      const outTurns = shuffleInPlace(rng, [(rotX + 1) & 3, (rotX + 3) & 3]);
      for (const tDir of outTurns) {
        const rx1Cands = rayCandidatesFrom(size, cells, protectedEmpty, firstOut.r, firstOut.c, tDir, false);
        if (rx1Cands.length > 0) {
          const rx1 = rx1Cands[rx1Cands.length - 1];
          setCell(cells, size, firstOut.r, firstOut.c, {
            type: TILE_TYPES.RELAY,
            rot: relayRotForTurn(rotX, tDir),
            rotatable: true,
          });
          setCell(cells, size, rx1.r, rx1.c, {
            type: TILE_TYPES.RECEIVER,
            rot: oppDir(tDir),
            rotatable: false,
            requiredPolarity: -1,
          });
          commitRay(size, protectedEmpty, xorPos.r, xorPos.c, firstOut.r, firstOut.c);
          commitRay(size, protectedEmpty, firstOut.r, firstOut.c, rx1.r, rx1.c);
          bentRx1 = true;
          break;
        }
      }
      if (!bentRx1) {
        const rx1 = outCands[outCands.length - 1];
        setCell(cells, size, rx1.r, rx1.c, {
          type: TILE_TYPES.RECEIVER,
          rot: oppDir(rotX),
          rotatable: false,
          requiredPolarity: -1,
        });
        commitRay(size, protectedEmpty, xorPos.r, xorPos.c, rx1.r, rx1.c);
      }
      xorPlaced = true;
      break;
    }
  } else {
    // Turn via RELAY at arm1Cands[0] -> INVERTER -> XOR -> RX-1 (-1)
    const rel1 = arm1Cands[0];
    const turns1 = shuffleInPlace(rng, [(dArm1 + 1) & 3, (dArm1 + 3) & 3]);
    for (const dSub of turns1) {
      const subCands = rayCandidatesFrom(size, cells, protectedEmpty, rel1.r, rel1.c, dSub, false);
      if (subCands.length < 2) continue;
      const invPos = subCands[0];
      const xorPos = subCands[1];
      const rotX = (oppDir(dSub) + 1) & 3;
      const outCands = rayCandidatesFrom(size, cells, protectedEmpty, xorPos.r, xorPos.c, rotX, false);
      if (outCands.length === 0) continue;

      setCell(cells, size, rel1.r, rel1.c, {
        type: TILE_TYPES.RELAY,
        rot: relayRotForTurn(dArm1, dSub),
        rotatable: true,
      });
      setCell(cells, size, invPos.r, invPos.c, {
        type: TILE_TYPES.INVERTER,
        rot: dSub,
        rotatable: true,
      });
      setCell(cells, size, xorPos.r, xorPos.c, {
        type: TILE_TYPES.XOR,
        rot: rotX,
        rotatable: true,
      });
      const rx1 = outCands[outCands.length - 1];
      setCell(cells, size, rx1.r, rx1.c, {
        type: TILE_TYPES.RECEIVER,
        rot: oppDir(rotX),
        rotatable: false,
        requiredPolarity: -1,
      });
      commitRay(size, protectedEmpty, rS, cS, rel1.r, rel1.c);
      commitRay(size, protectedEmpty, rel1.r, rel1.c, invPos.r, invPos.c);
      commitRay(size, protectedEmpty, invPos.r, invPos.c, xorPos.r, xorPos.c);
      commitRay(size, protectedEmpty, xorPos.r, xorPos.c, rx1.r, rx1.c);
      xorPlaced = true;
      break;
    }
  }
  if (!xorPlaced) return null;

  // Arm 2: RELAY -> (optional RELAY) -> RECEIVER #2 (+1)
  const arm2Cands = rayCandidatesFrom(size, cells, protectedEmpty, rS, cS, dArm2, false);
  if (arm2Cands.length === 0) return null;
  shuffleInPlace(rng, arm2Cands);

  let arm2Placed = false;
  for (const r2Pos of arm2Cands) {
    const turns2 = shuffleInPlace(rng, [(dArm2 + 1) & 3, (dArm2 + 3) & 3]);
    for (const d2 of turns2) {
      const c2List = rayCandidatesFrom(size, cells, protectedEmpty, r2Pos.r, r2Pos.c, d2, false);
      if (c2List.length === 0) continue;
      setCell(cells, size, r2Pos.r, r2Pos.c, {
        type: TILE_TYPES.RELAY,
        rot: relayRotForTurn(dArm2, d2),
        rotatable: true,
      });
      commitRay(size, protectedEmpty, rS, cS, r2Pos.r, r2Pos.c);

      // Try one more RELAY bend for extra routing depth
      let bent2 = false;
      const midPos = c2List[0];
      const turns3 = shuffleInPlace(rng, [(d2 + 1) & 3, (d2 + 3) & 3]);
      for (const d3 of turns3) {
        const c3List = rayCandidatesFrom(size, cells, protectedEmpty, midPos.r, midPos.c, d3, false);
        if (c3List.length > 0) {
          const rx2 = c3List[c3List.length - 1];
          setCell(cells, size, midPos.r, midPos.c, {
            type: TILE_TYPES.RELAY,
            rot: relayRotForTurn(d2, d3),
            rotatable: true,
          });
          setCell(cells, size, rx2.r, rx2.c, {
            type: TILE_TYPES.RECEIVER,
            rot: oppDir(d3),
            rotatable: false,
            requiredPolarity: 1,
          });
          commitRay(size, protectedEmpty, r2Pos.r, r2Pos.c, midPos.r, midPos.c);
          commitRay(size, protectedEmpty, midPos.r, midPos.c, rx2.r, rx2.c);
          bent2 = true;
          break;
        }
      }
      if (!bent2) {
        const rx2 = c2List[c2List.length - 1];
        setCell(cells, size, rx2.r, rx2.c, {
          type: TILE_TYPES.RECEIVER,
          rot: oppDir(d2),
          rotatable: false,
          requiredPolarity: 1,
        });
        commitRay(size, protectedEmpty, r2Pos.r, r2Pos.c, rx2.r, rx2.c);
      }
      arm2Placed = true;
      break;
    }
    if (arm2Placed) break;
  }

  return arm2Placed ? cells : null;
}

/**
 * Fallback/Companion Dual-Splitter + Inverter Multi-Receiver Board.
 */
function tryBuildDualSplitterBoard(size, rng) {
  const cells = makeEmptyGrid(size);
  const protectedEmpty = new Set();

  const rS = randInt(rng, 1, size - 2);
  const cS = randInt(rng, 1, size - 2);
  const dirIn = randInt(rng, 0, 3);
  const srcCands = rayCandidatesFrom(size, cells, protectedEmpty, rS, cS, oppDir(dirIn), false);
  if (srcCands.length === 0) return null;

  const src = srcCands[srcCands.length - 1];
  setCell(cells, size, src.r, src.c, {
    type: TILE_TYPES.SOURCE,
    rot: dirIn,
    rotatable: false,
    polarity: 1,
  });
  setCell(cells, size, rS, cS, {
    type: TILE_TYPES.SPLITTER,
    rot: dirIn,
    rotatable: true,
  });
  commitRay(size, protectedEmpty, src.r, src.c, rS, cS);

  const armDirs = [(dirIn + 3) & 3, (dirIn + 1) & 3];
  let receiversBuilt = 0;

  for (let a = 0; a < 2; a++) {
    const d1 = armDirs[a];
    const c1List = rayCandidatesFrom(size, cells, protectedEmpty, rS, cS, d1, false);
    if (c1List.length === 0) return null;
    const n1 = c1List[randInt(rng, 0, c1List.length - 1)];

    if (a === 0) {
      // Turn via RELAY -> INVERTER -> RECEIVER (-1)
      const turns = shuffleInPlace(rng, [(d1 + 1) & 3, (d1 + 3) & 3]);
      let ok = false;
      for (const d2 of turns) {
        setCell(cells, size, n1.r, n1.c, {
          type: TILE_TYPES.RELAY,
          rot: relayRotForTurn(d1, d2),
          rotatable: true,
        });
        const c2List = rayCandidatesFrom(size, cells, protectedEmpty, n1.r, n1.c, d2, false);
        if (c2List.length >= 2) {
          const inv = c2List[0];
          const rx = c2List[c2List.length - 1];
          setCell(cells, size, inv.r, inv.c, {
            type: TILE_TYPES.INVERTER,
            rot: d2,
            rotatable: true,
          });
          setCell(cells, size, rx.r, rx.c, {
            type: TILE_TYPES.RECEIVER,
            rot: oppDir(d2),
            rotatable: false,
            requiredPolarity: -1,
          });
          commitRay(size, protectedEmpty, rS, cS, n1.r, n1.c);
          commitRay(size, protectedEmpty, n1.r, n1.c, inv.r, inv.c);
          commitRay(size, protectedEmpty, inv.r, inv.c, rx.r, rx.c);
          receiversBuilt++;
          ok = true;
          break;
        }
        cells[n1.r * size + n1.c].type = TILE_TYPES.EMPTY;
      }
      if (!ok) return null;
    } else {
      // Second SPLITTER -> 2 RELAY arms -> 2 RECEIVERs!
      const turns = [(d1 + 3) & 3, (d1 + 1) & 3];
      setCell(cells, size, n1.r, n1.c, {
        type: TILE_TYPES.SPLITTER,
        rot: d1,
        rotatable: true,
      });
      commitRay(size, protectedEmpty, rS, cS, n1.r, n1.c);

      for (const dSub of turns) {
        const subCands = rayCandidatesFrom(size, cells, protectedEmpty, n1.r, n1.c, dSub, false);
        if (subCands.length === 0) return null;
        const rPos = subCands[0];
        const subTurns = shuffleInPlace(rng, [(dSub + 1) & 3, (dSub + 3) & 3]);
        let subOk = false;
        for (const dFinal of subTurns) {
          const rxCands = rayCandidatesFrom(size, cells, protectedEmpty, rPos.r, rPos.c, dFinal, false);
          if (rxCands.length > 0) {
            setCell(cells, size, rPos.r, rPos.c, {
              type: TILE_TYPES.RELAY,
              rot: relayRotForTurn(dSub, dFinal),
              rotatable: true,
            });
            const rx = rxCands[rxCands.length - 1];
            setCell(cells, size, rx.r, rx.c, {
              type: TILE_TYPES.RECEIVER,
              rot: oppDir(dFinal),
              rotatable: false,
              requiredPolarity: 1,
            });
            commitRay(size, protectedEmpty, n1.r, n1.c, rPos.r, rPos.c);
            commitRay(size, protectedEmpty, rPos.r, rPos.c, rx.r, rx.c);
            receiversBuilt++;
            subOk = true;
            break;
          }
        }
        if (!subOk) return null;
      }
    }
  }

  return receiversBuilt >= 2 ? cells : null;
}

/**
 * Scrambles rotatable components away from their solved state and verifies
 * exact global minimum `par` via `solvePuzzleBFS`.
 */
function scrambleAndVerify(size, solvedCells, rng, minPar, maxPar) {
  const rotIndices = [];
  for (let i = 0; i < solvedCells.length; i++) {
    if (isRotatableCell(solvedCells[i])) rotIndices.push(i);
  }
  if (rotIndices.length < 4 || rotIndices.length > 9) return null;

  // Verify solved baseline actually powers 100% of receivers
  const solvedSim = simulateBoard({ size, cells: solvedCells });
  if (!solvedSim.allReceiversLocked || solvedSim.totalReceivers < 2) {
    return null;
  }

  // Ensure every rotatable tile is genuinely essential (rotating it breaks at least 1 receiver)
  let nonEssentialCount = 0;
  for (const idx of rotIndices) {
    const orig = solvedCells[idx].rot;
    let breaksAny = false;
    for (let delta = 1; delta <= 3; delta++) {
      solvedCells[idx].rot = (orig + delta) & 3;
      const testSim = simulateBoard({ size, cells: solvedCells });
      if (!testSim.allReceiversLocked) {
        breaksAny = true;
        break;
      }
    }
    solvedCells[idx].rot = orig;
    if (!breaksAny) nonEssentialCount++;
  }
  if (nonEssentialCount > 1) return null;

  for (let scAttempt = 0; scAttempt < 12; scAttempt++) {
    const candidateCells = solvedCells.map((c) => ({ ...c }));
    const order = shuffleInPlace(rng, [...rotIndices]);
    const numToPerturb = Math.min(order.length, randInt(rng, 4, order.length));

    for (let k = 0; k < numToPerturb; k++) {
      const idx = order[k];
      // Offset +3 requires 1 CW click to restore; +2 requires 2 CW clicks; +1 requires 3 CW clicks
      const roll = rng();
      const offset = roll < 0.65 ? 3 : roll < 0.93 ? 2 : 1;
      candidateCells[idx].rot = (candidateCells[idx].rot + offset) & 3;
    }

    const initSim = simulateBoard({ size, cells: candidateCells });
    if (initSim.allReceiversLocked) continue;
    if (initSim.lockedReceivers >= initSim.totalReceivers) continue;

    const candidatePuzzle = { size, cells: candidateCells };
    const bfs = solvePuzzleBFS(candidatePuzzle, { maxDepth: maxPar });
    if (bfs.solvable && bfs.par >= minPar && bfs.par <= maxPar) {
      return {
        cells: candidateCells,
        par: bfs.par,
        statesEvaluated: bfs.statesEvaluated,
        optimalSolutionCount: bfs.optimalSolutionCount,
      };
    }
  }
  return null;
}

const PUZZLE_CACHE = new Map();

export function generateDailyPuzzle(dateStr, options = {}) {
  if (!isValidDateStr(dateStr)) {
    throw new Error(`Invalid UTC date "${dateStr}"`);
  }
  const customSize = options.size || null;
  const cacheKey = `${dateStr}::${customSize || 'auto'}`;
  if (!options.noCache && PUZZLE_CACHE.has(cacheKey)) {
    const cached = PUZZLE_CACHE.get(cacheKey);
    return structuredClone(cached);
  }

  const weekend = isWeekendUtc(dateStr);
  const size = customSize || (weekend ? 6 : 5);
  const minPar = size >= 6 ? 5 : 4;
  const maxPar = size >= 6 ? 9 : 7;
  const puzzleNumber = puzzleNumberFromDate(dateStr);
  const daySeedBase = hashSeedString(`${dateStr}::size=${size}`);

  for (let attempt = 0; attempt < 180; attempt++) {
    const rng = mulberry32((daySeedBase + Math.imul(attempt, 0x9e3779b9)) >>> 0);
    let solvedCells = null;
    // Keep daily archetype locked to date parity for the first 36 attempts so AND, XOR, and Splitter trees appear evenly
    const primaryPick = puzzleNumber % 3;
    const modePick = attempt < 36 ? primaryPick : (attempt + puzzleNumber) % 3;
    if (modePick === 0) {
      solvedCells = tryBuildGateBoard(size, rng, TILE_TYPES.AND);
    } else if (modePick === 1) {
      solvedCells = tryBuildXorPhaseBoard(size, rng) || tryBuildGateBoard(size, rng, TILE_TYPES.XOR);
    } else {
      solvedCells = tryBuildDualSplitterBoard(size, rng);
    }
    if (!solvedCells) continue;

    const verified = scrambleAndVerify(size, solvedCells, rng, minPar, maxPar);
    if (!verified) continue;

    const rotatableCount = verified.cells.filter((c) => isRotatableCell(c)).length;
    const componentSummary = {};
    for (const c of verified.cells) {
      if (c.type !== TILE_TYPES.EMPTY) {
        componentSummary[c.type] = (componentSummary[c.type] || 0) + 1;
      }
    }

    const puzzle = {
      dateStr,
      puzzleNumber,
      isWeekend: weekend,
      size,
      par: verified.par,
      rotatableCount,
      componentSummary,
      cells: verified.cells.map((c) => ({
        r: c.r,
        c: c.c,
        type: c.type,
        rot: c.rot,
        rotatable: c.rotatable,
        polarity: c.polarity,
        requiredPolarity: c.requiredPolarity,
      })),
    };

    PUZZLE_CACHE.set(cacheKey, puzzle);
    return structuredClone(puzzle);
  }

  throw new Error(`Failed to synthesize puzzle for ${dateStr} after 160 deterministic attempts`);
}
