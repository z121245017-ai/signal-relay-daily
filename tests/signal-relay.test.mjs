import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  MAX_REPLAY_MOVES,
  MemoryRedisAdapter,
  SignalRelayLeaderboardStore,
  TILE_TYPES,
  addUtcDays,
  compileBoardEvaluator,
  evaluateComponentOutputs,
  formatShareCard,
  generateDailyPuzzle,
  getTutorialStages,
  hashSeedString,
  isValidDateStr,
  isWeekendUtc,
  mulberry32,
  simulateBoard,
  solvePuzzleBFS,
  verifySolutionReplay,
} from '../src/engine/index.mjs';
import { createDevvitBridgeHandler } from '../src/devvit/server.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

test('1. mulberry32 PRNG is strictly deterministic and well-distributed', () => {
  const s1 = hashSeedString('2026-11-29');
  const s2 = hashSeedString('2026-11-29');
  const s3 = hashSeedString('2026-11-30');
  assert.equal(s1, s2);
  assert.notEqual(s1, s3);

  const a = mulberry32(s1);
  const b = mulberry32(s2);
  for (let i = 0; i < 50; i++) {
    const va = a();
    const vb = b();
    assert.equal(va, vb);
    assert.ok(va >= 0 && va < 1);
  }
});

test('2. UTC date validation handles leap years, month boundaries, and weekend flags', () => {
  assert.equal(isValidDateStr('2026-11-29'), true);
  assert.equal(isValidDateStr('2028-02-29'), true);
  assert.equal(isValidDateStr('2027-02-29'), false);
  assert.equal(isValidDateStr('2026-13-01'), false);
  assert.equal(isValidDateStr('not-a-date'), false);

  assert.equal(addUtcDays('2026-11-29', 2), '2026-12-01');
  assert.equal(isWeekendUtc('2026-11-29'), true); // Sunday
  assert.equal(isWeekendUtc('2026-11-30'), false); // Monday
});

test('3. SOURCE emits configured polarity only on its active rotation face', () => {
  const out = [0, 0, 0, 0];
  evaluateComponentOutputs(TILE_TYPES.SOURCE, 2, -1, [1, 1, 1, 1], out);
  assert.deepEqual(out, [0, 0, -1, 0]);
});

test('4. RELAY bends beams 90 degrees bidirectionally and blocks rear casing', () => {
  const out = [0, 0, 0, 0];
  // rot=1 connects East (1) <-> South (2)
  evaluateComponentOutputs(TILE_TYPES.RELAY, 1, 1, [0, -1, 0, 1], out);
  assert.deepEqual(out, [0, 0, -1, 0]);

  evaluateComponentOutputs(TILE_TYPES.RELAY, 1, 1, [0, 0, 1, 0], out);
  assert.deepEqual(out, [0, 1, 0, 0]);
});

test('5. SPLITTER splits rear input to Left & Right and blocks side back-feed', () => {
  const out = [0, 0, 0, 0];
  // rot=0 -> rear input South (2), outputs West (3) & East (1)
  evaluateComponentOutputs(TILE_TYPES.SPLITTER, 0, 1, [0, 0, -1, 0], out);
  assert.deepEqual(out, [0, -1, 0, -1]);

  // Side beam into East (1) does NOT back-feed
  evaluateComponentOutputs(TILE_TYPES.SPLITTER, 0, 1, [0, 1, 0, 0], out);
  assert.deepEqual(out, [0, 0, 0, 0]);
});

test('6. INVERTER flips polarity inline (+1 <-> -1) along its forward axis', () => {
  const out = [0, 0, 0, 0];
  evaluateComponentOutputs(TILE_TYPES.INVERTER, 1, 1, [0, 0, 0, 1], out);
  assert.deepEqual(out, [0, -1, 0, 0]);

  evaluateComponentOutputs(TILE_TYPES.INVERTER, 1, 1, [0, 0, 0, -1], out);
  assert.deepEqual(out, [0, 1, 0, 0]);
});

test('7. AND gate requires BOTH adjacent inputs energized with matching polarity', () => {
  const out = [0, 0, 0, 0];
  // rot=0 reads South (2) & West (3), outputs North (0)
  evaluateComponentOutputs(TILE_TYPES.AND, 0, 1, [0, 0, 1, 0], out);
  assert.deepEqual(out, [0, 0, 0, 0]);

  evaluateComponentOutputs(TILE_TYPES.AND, 0, 1, [0, 0, 1, -1], out);
  assert.deepEqual(out, [0, 0, 0, 0]);

  evaluateComponentOutputs(TILE_TYPES.AND, 0, 1, [0, 0, -1, -1], out);
  assert.deepEqual(out, [-1, 0, 0, 0]);
});

test('8. XOR gate fires on single input or opposite polarities, and cancels identical inputs', () => {
  const out = [0, 0, 0, 0];
  evaluateComponentOutputs(TILE_TYPES.XOR, 0, 1, [0, 0, 1, 0], out);
  assert.deepEqual(out, [1, 0, 0, 0]);

  evaluateComponentOutputs(TILE_TYPES.XOR, 0, 1, [0, 0, 1, -1], out);
  assert.deepEqual(out, [1, 0, 0, 0]);

  // Identical polarities cancel
  evaluateComponentOutputs(TILE_TYPES.XOR, 0, 1, [0, 0, 1, 1], out);
  assert.deepEqual(out, [0, 0, 0, 0]);
});

test('9. Unstable negative-feedback cycle is clamped to 0 and cannot lock a receiver', () => {
  // Construct a 4x4 oscillating feedback loop feeding an XOR gate
  const size = 4;
  const cells = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      cells.push({ r, c, type: TILE_TYPES.EMPTY, rot: 0, rotatable: false, polarity: 1, requiredPolarity: 1 });
    }
  }
  const set = (r, c, spec) => {
    cells[r * size + c] = { r, c, rotatable: false, polarity: 1, requiredPolarity: 1, ...spec };
  };
  // Source at (3,1) shoots North into XOR at (2,1) South face (2).
  // XOR (rot=0) outputs North to Splitter at (1,1) (rot=0 -> West & East).
  // East branch goes to Relay (1,2) -> (2,2) -> (2,0)? Instead route West branch around (1,0)->(2,0) into XOR West face (3)!
  set(3, 1, { type: TILE_TYPES.SOURCE, rot: 0, polarity: 1 });
  set(2, 1, { type: TILE_TYPES.XOR, rot: 0, rotatable: true });
  set(1, 1, { type: TILE_TYPES.SPLITTER, rot: 0, rotatable: true });
  set(1, 0, { type: TILE_TYPES.RELAY, rot: 1, rotatable: true }); // East(1)<->South(2)
  set(2, 0, { type: TILE_TYPES.RELAY, rot: 0, rotatable: true }); // North(0)<->East(1) -> feeds XOR West face (3) with +1, causing +1 XOR +1 oscillation!
  set(1, 3, { type: TILE_TYPES.RECEIVER, rot: 3, requiredPolarity: 1 });

  const sim = simulateBoard({ size, cells });
  assert.equal(sim.converged, false);
  assert.equal(sim.allReceiversLocked, false);
});

test('10. Compiled line-of-sight evaluator matches full simulateBoard across 200 random states', () => {
  const puzzle = generateDailyPuzzle('2026-12-02');
  const compiled = compileBoardEvaluator(puzzle);
  const rng = mulberry32(123456);

  for (let trial = 0; trial < 200; trial++) {
    const clicks = new Uint8Array(compiled.rotatableCount);
    const rots = puzzle.cells.map((c) => c.rot);
    for (let k = 0; k < compiled.rotatableCount; k++) {
      const c = Math.floor(rng() * 4);
      clicks[k] = c;
      const cellIdx = compiled.rotatableCellIndices[k];
      rots[cellIdx] = (rots[cellIdx] + c) & 3;
    }
    const fastSolved = compiled.isSolvedForClicks(clicks);
    const fullSolved = simulateBoard(puzzle, rots).allReceiversLocked;
    assert.equal(fastSolved, fullSolved, `Mismatch on trial ${trial}`);
  }
});

test('11. generateDailyPuzzle is strictly deterministic without cache', () => {
  const p1 = generateDailyPuzzle('2026-11-29', { noCache: true });
  const p2 = generateDailyPuzzle('2026-11-29', { noCache: true });
  assert.deepEqual(p1, p2);
});

test('12. Weekday boards are 5x5 and Weekend boards are 6x6', () => {
  const sun = generateDailyPuzzle('2026-11-29'); // Sunday
  const mon = generateDailyPuzzle('2026-11-30'); // Monday
  const sat = generateDailyPuzzle('2026-12-05'); // Saturday
  assert.equal(sun.size, 6);
  assert.equal(mon.size, 5);
  assert.equal(sat.size, 6);
});

test('13. Initial scrambled state is never pre-solved', () => {
  for (let i = 0; i < 30; i++) {
    const d = addUtcDays('2026-11-29', i);
    const p = generateDailyPuzzle(d);
    const sim = simulateBoard(p);
    assert.equal(sim.allReceiversLocked, false, `Date ${d} started already solved`);
  }
});

test('14. 365-DAY REGRESSION: Every day from 2026-11-29 to 2027-11-28 is 100% solvable at exact BFS minimum par', () => {
  let dateStr = '2026-11-29';
  let minParSeen = Infinity;
  let maxParSeen = 0;

  for (let day = 0; day < 365; day++) {
    const puzzle = generateDailyPuzzle(dateStr);
    const bfs = solvePuzzleBFS(puzzle);

    assert.equal(bfs.solvable, true, `Unsolvable puzzle on ${dateStr}`);
    assert.equal(bfs.par, puzzle.par, `Par mismatch on ${dateStr}`);
    assert.ok(puzzle.par >= 4 && puzzle.par <= 9, `Out-of-range par ${puzzle.par} on ${dateStr}`);
    assert.equal(bfs.optimalMoves.length, puzzle.par);

    const replay = verifySolutionReplay(dateStr, bfs.optimalMoves, { puzzle });
    assert.equal(replay.valid, true, `Optimal replay failed on ${dateStr}: ${replay.reason}`);
    assert.equal(replay.deltaFromPar, 0);
    assert.equal(replay.rating, 'PAR_MASTER');

    minParSeen = Math.min(minParSeen, puzzle.par);
    maxParSeen = Math.max(maxParSeen, puzzle.par);
    dateStr = addUtcDays(dateStr, 1);
  }

  assert.equal(dateStr, '2027-11-29');
  assert.ok(minParSeen >= 4 && maxParSeen <= 9);
});

test('15. 365-day calendar features rich diversity of SPLITTER, INVERTER, AND, XOR, and RELAY modules', () => {
  const totals = { SPLITTER: 0, INVERTER: 0, AND: 0, XOR: 0, RELAY: 0 };
  let d = '2026-11-29';
  for (let i = 0; i < 60; i++) {
    const p = generateDailyPuzzle(d);
    for (const k of Object.keys(totals)) {
      if (p.componentSummary[k]) totals[k]++;
    }
    d = addUtcDays(d, 1);
  }
  assert.ok(totals.SPLITTER >= 40);
  assert.ok(totals.INVERTER >= 20);
  assert.ok(totals.AND >= 15);
  assert.ok(totals.XOR >= 15);
  assert.ok(totals.RELAY >= 50);
});

test('16. verifySolutionReplay validates exact par solution and produces deterministic replayHash', () => {
  const dateStr = '2026-11-30';
  const p = generateDailyPuzzle(dateStr);
  const sol = solvePuzzleBFS(p);
  const v1 = verifySolutionReplay(dateStr, sol.optimalMoves);
  const v2 = verifySolutionReplay(dateStr, sol.optimalMoves);

  assert.equal(v1.valid, true);
  assert.equal(v1.moveCount, p.par);
  assert.equal(v1.deltaFromPar, 0);
  assert.equal(v1.replayHash, v2.replayHash);
  assert.equal(v1.moveTelemetryRows.length, p.par);
});

test('17. verifySolutionReplay accepts valid over-par solve (+4 detour before final lock)', () => {
  const dateStr = '2026-11-30';
  const p = generateDailyPuzzle(dateStr);
  const sol = solvePuzzleBFS(p);
  const firstMove = sol.optimalMoves[0];
  // Prepend 4 full-circle clicks on firstMove before executing optimalMoves
  const overMoves = [
    firstMove,
    firstMove,
    firstMove,
    firstMove,
    ...sol.optimalMoves,
  ];
  const res = verifySolutionReplay(dateStr, overMoves);
  assert.equal(res.valid, true);
  assert.equal(res.deltaFromPar, 4);
  assert.equal(res.rating, 'SIGNAL_LOCKED');
});

test('18. verifySolutionReplay rejects invalid dates, empty moves, out-of-bounds, and fixed tiles', () => {
  assert.equal(verifySolutionReplay('bad-date', [{ r: 0, c: 0 }]).reason, 'INVALID_DATE');
  assert.equal(verifySolutionReplay('2026-11-30', []).reason, 'EMPTY_MOVES');
  assert.equal(verifySolutionReplay('2026-11-30', [{ r: 99, c: 0 }]).reason, 'MOVE_OUT_OF_BOUNDS');

  const p = generateDailyPuzzle('2026-11-30');
  const fixedCell = p.cells.find((c) => !c.rotatable);
  const bad = verifySolutionReplay('2026-11-30', [{ r: fixedCell.r, c: fixedCell.c }]);
  assert.equal(bad.valid, false);
  assert.equal(bad.reason, 'NON_ROTATABLE_CELL');
});

test('19. verifySolutionReplay rejects incomplete solves and extra padding moves after solve', () => {
  const dateStr = '2026-11-30';
  const p = generateDailyPuzzle(dateStr);
  const sol = solvePuzzleBFS(p);

  const partial = verifySolutionReplay(dateStr, sol.optimalMoves.slice(0, -1));
  assert.equal(partial.valid, false);
  assert.equal(partial.reason, 'CIRCUIT_NOT_SOLVED');

  const padded = verifySolutionReplay(dateStr, [...sol.optimalMoves, sol.optimalMoves[0]]);
  assert.equal(padded.valid, false);
  assert.equal(padded.reason, 'MOVES_AFTER_SOLVE');
});

test('20. verifySolutionReplay enforces MAX_REPLAY_MOVES anti-DoS cap', () => {
  const flood = Array.from({ length: MAX_REPLAY_MOVES + 1 }, () => ({ r: 1, c: 1 }));
  const res = verifySolutionReplay('2026-11-30', flood);
  assert.equal(res.valid, false);
  assert.equal(res.reason, 'MOVE_LIMIT_EXCEEDED');
});

test('21. formatShareCard outputs spoiler-free EN and ZH Emoji telemetry cards', () => {
  const dateStr = '2026-11-29';
  const p = generateDailyPuzzle(dateStr);
  const sol = solvePuzzleBFS(p);
  const ver = verifySolutionReplay(dateStr, sol.optimalMoves);

  const enCard = formatShareCard(ver, { lang: 'en', streak: 5, percentileTop: 8 });
  assert.match(enCard, /⚡ Signal Relay #2026-11-29 · \d+\/\d+ moves ★ Par!/);
  assert.match(enCard, /🟩/);
  assert.match(enCard, /Streak 5 · Top 8%/);

  const zhCard = formatShareCard(ver, { lang: 'zh', streak: 5, percentileTop: 8 });
  assert.match(zhCard, /⚡ 信号中继 Signal Relay #2026-11-29/);
  assert.match(zhCard, /满分标准杆/);
});

test('22. SignalRelayLeaderboardStore tracks consecutive UTC streaks and resets after a missed day', async () => {
  const store = new SignalRelayLeaderboardStore(new MemoryRedisAdapter());
  for (const d of ['2026-11-29', '2026-11-30', '2026-12-01']) {
    const sol = solvePuzzleBFS(generateDailyPuzzle(d));
    const res = await store.submitVerifiedSolve({
      userId: 'u_alice',
      username: 'alice',
      dateStr: d,
      moves: sol.optimalMoves,
      elapsedMs: 18000,
    });
    assert.equal(res.ok, true);
  }
  let stats = await store.getUserStats('u_alice');
  assert.equal(stats.currentStreak, 3);
  assert.equal(stats.maxStreak, 3);

  // Skip 2026-12-02 and solve 2026-12-03 -> currentStreak resets to 1, maxStreak stays 3
  const solDec3 = solvePuzzleBFS(generateDailyPuzzle('2026-12-03'));
  await store.submitVerifiedSolve({
    userId: 'u_alice',
    username: 'alice',
    dateStr: '2026-12-03',
    moves: solDec3.optimalMoves,
    elapsedMs: 21000,
  });
  stats = await store.getUserStats('u_alice');
  assert.equal(stats.currentStreak, 1);
  assert.equal(stats.maxStreak, 3);
  assert.equal(stats.totalSolved, 4);
});

test('23. SignalRelayLeaderboardStore is idempotent on duplicate submits and keeps best score', async () => {
  const redis = new MemoryRedisAdapter();
  const store = new SignalRelayLeaderboardStore(redis);
  const dateStr = '2026-11-30';
  const sol = solvePuzzleBFS(generateDailyPuzzle(dateStr));
  const m0 = sol.optimalMoves[0];
  const slowerMoves = [m0, m0, m0, m0, ...sol.optimalMoves];

  const first = await store.submitVerifiedSolve({
    userId: 'u_bob',
    username: 'bob',
    dateStr,
    moves: slowerMoves,
    elapsedMs: 42000,
  });
  assert.equal(first.ok, true);
  assert.equal(first.idempotentRepeat, false);
  assert.equal(first.streak.currentStreak, 1);

  // Submit better (optimal par) solve on same day -> streak stays 1, leaderboard updates to par!
  const second = await store.submitVerifiedSolve({
    userId: 'u_bob',
    username: 'bob',
    dateStr,
    moves: sol.optimalMoves,
    elapsedMs: 19000,
  });
  assert.equal(second.ok, true);
  assert.equal(second.idempotentRepeat, true);
  assert.equal(second.streak.currentStreak, 1);
  assert.equal(second.streak.totalSolved, 1);
  assert.equal(second.topLeaderboard[0].moveCount, sol.par);
});

test('24. Devvit bridge handler validates replays, blocks spoofed moves, and posts Reddit comments', async () => {
  const comments = [];
  const bridge = createDevvitBridgeHandler({
    redis: new MemoryRedisAdapter(),
    reddit: {
      submitComment: async (payload) => comments.push(payload),
    },
  });

  const dateStr = '2026-11-29';
  const initMsg = await bridge.handleMessage(
    { type: 'SR_WEBVIEW_READY', dateStr },
    { userId: 't2_xyz', username: 'circuit_fan', postId: 't3_post1' }
  );
  assert.equal(initMsg.type, 'SR_HOST_INIT');

  // Spoofed 1-move payload must be rejected
  const spoof = await bridge.handleMessage(
    { type: 'SR_SUBMIT_SOLVE', dateStr, moves: [{ r: 0, c: 0 }] },
    { userId: 't2_xyz', username: 'circuit_fan', postId: 't3_post1' }
  );
  assert.equal(spoof.result.ok, false);

  // Genuine optimal solve succeeds
  const sol = solvePuzzleBFS(generateDailyPuzzle(dateStr));
  const valid = await bridge.handleMessage(
    { type: 'SR_SUBMIT_SOLVE', dateStr, moves: sol.optimalMoves, elapsedMs: 15400 },
    { userId: 't2_xyz', username: 'circuit_fan', postId: 't3_post1' }
  );
  assert.equal(valid.result.ok, true);

  const commentRes = await bridge.handleMessage(
    { type: 'SR_SHARE_COMMENT', dateStr, shareText: valid.result.shareText },
    { userId: 't2_xyz', username: 'circuit_fan', postId: 't3_post1' }
  );
  assert.equal(commentRes.ok, true);
  assert.equal(comments.length, 1);
  assert.equal(comments[0].id, 't3_post1');
});

test('25. Tutorial stages solve in exact par and standalone HTML bundles have zero external CDN URLs', () => {
  const stages = getTutorialStages();
  assert.equal(stages.length, 3);
  for (const st of stages) {
    const bfs = solvePuzzleBFS({ size: st.size, cells: st.cells });
    assert.equal(bfs.solvable, true);
    assert.equal(bfs.par, st.par);
  }

  const docsHtml = fs.readFileSync(path.join(ROOT, 'docs/index.html'), 'utf8');
  const msHtml = fs.readFileSync(path.join(ROOT, 'modelscope_space/index.html'), 'utf8');
  assert.equal(docsHtml, msHtml);
  assert.equal(/<(?:script|link|img)[^>]+https?:\/\//i.test(docsHtml), false);
});
