import assert from 'node:assert/strict';
import test from 'node:test';
import { MemoryRedisAdapter, SignalRelayLeaderboardStore, generateDailyPuzzle, solvePuzzleBFS } from '../src/engine/index.mjs';

const userId = 't2_test';
const username = 'player';
function play(store, day, elapsedMs = 10000, extraRotations = false) {
  const { optimalMoves } = solvePuzzleBFS(generateDailyPuzzle(day));
  const moves = extraRotations ? [...Array(4).fill(optimalMoves[0]), ...optimalMoves] : optimalMoves;
  return store.submitVerifiedSolve({ userId, username, dateStr: day, moves, elapsedMs });
}

test('two server instances save the same solve exactly once and preserve the faster result', async () => {
  const redis = new MemoryRedisAdapter();
  const day = '2026-11-30';
  const [a, b] = await Promise.all([
    play(new SignalRelayLeaderboardStore(redis), day, 25000),
    play(new SignalRelayLeaderboardStore(redis), day, 10000),
  ]);
  assert.deepEqual([a.idempotentRepeat, b.idempotentRepeat].sort(), [false, true]);
  assert.equal(await redis.hGet('sr:user:t2_test', 'totalSolved'), '1');
  assert.equal(await redis.hGet('sr:user:t2_test', 'parSolves'), '1');
  assert.deepEqual(await redis.hGetAll('sr:hist:2026-11-30'), { 0: '1' });
  assert.equal(await redis.hGet('sr:solve:2026-11-30:t2_test', 'elapsedMs'), '10000');
  assert.equal(await redis.zCard('sr:lb:2026-11-30'), 1);
});

test('a better replay moves one histogram entry and credits par only once', async () => {
  const redis = new MemoryRedisAdapter();
  const store = new SignalRelayLeaderboardStore(redis);
  const day = '2026-11-30';
  await play(store, day, 18000, true);
  await Promise.all([play(store, day), play(store, day)]);
  assert.equal(await redis.hGet('sr:hist:2026-11-30', '4+'), '0');
  assert.equal(await redis.hGet('sr:hist:2026-11-30', '0'), '1');
  assert.equal((await store.getUserStats(userId)).parSolves, 1);
});

test('an older post preserves the latest streak and filling a gap joins both runs', async () => {
  const store = new SignalRelayLeaderboardStore(new MemoryRedisAdapter());
  for (const day of ['2026-11-29', '2026-11-30', '2026-11-24', '2026-12-01']) {
    await play(store, day);
  }
  assert.deepEqual(await store.getUserStats(userId), {
    currentStreak: 3, maxStreak: 3, totalSolved: 4, parSolves: 4, lastSolvedDate: '2026-12-01',
  });
  await Promise.all([play(store, '2026-12-03'), play(store, '2026-12-02')]);
  assert.deepEqual(await store.getUserStats(userId), {
    currentStreak: 5, maxStreak: 5, totalSolved: 6, parSolves: 6, lastSolvedDate: '2026-12-03',
  });
});

test('older receipts without a streak index remain eligible for bridging two runs', async () => {
  const redis = new MemoryRedisAdapter();
  await redis.hSet('sr:user:t2_test', { lastSolvedDate: '2026-12-02', currentStreak: '2', maxStreak: '2', totalSolved: '4', parSolves: '4' });
  for (const day of ['2026-11-28', '2026-11-29', '2026-12-01', '2026-12-02']) {
    await redis.hSet(`sr:solve:${day}:t2_test`, { moveCount: '4' });
  }
  const store = new SignalRelayLeaderboardStore(redis);
  await play(store, '2026-11-30');
  assert.deepEqual(await store.getUserStats(userId), {
    currentStreak: 5, maxStreak: 5, totalSolved: 5, parSolves: 5, lastSolvedDate: '2026-12-02',
  });
});

test('an interrupted commit can be replayed without incrementing totals twice', async () => {
  class LostResponseRedis extends MemoryRedisAdapter {
    lost = false;
    async watch(...keys) {
      const tx = await super.watch(...keys);
      const exec = tx.exec;
      tx.exec = async () => {
        const reply = await exec();
        if (!this.lost) {
          this.lost = true;
          throw new Error('Lost response');
        }
        return reply;
      };
      return tx;
    }
  }
  const redis = new LostResponseRedis();
  const store = new SignalRelayLeaderboardStore(redis);
  await assert.rejects(play(store, '2026-11-30'), /Lost response/);
  assert.equal((await play(store, '2026-11-30')).idempotentRepeat, true);
  assert.deepEqual(await redis.hGetAll('sr:hist:2026-11-30'), { 0: '1' });
  assert.equal((await store.getUserStats(userId)).totalSolved, 1);
});
