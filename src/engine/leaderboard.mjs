/**
 * Redis-Compatible Leaderboard, Consecutive Streak & Percentile Histogram Store.
 *
 * Works seamlessly with Devvit `context.redis` in production and `MemoryRedisAdapter`
 * in unit tests or standalone local simulations.
 */

import { addUtcDays, hashSeedString, mulberry32 } from './prng.mjs';
import { formatShareCard, verifySolutionReplay } from './validator.mjs';

export class MemoryRedisAdapter {
  constructor() {
    this.hashes = new Map();
    this.zsets = new Map();
    this.kv = new Map();
  }

  async hGet(key, field) {
    const h = this.hashes.get(key);
    return h && h.has(field) ? h.get(field) : undefined;
  }

  async hSet(key, fieldValues) {
    if (!this.hashes.has(key)) this.hashes.set(key, new Map());
    const h = this.hashes.get(key);
    for (const [f, v] of Object.entries(fieldValues)) {
      h.set(f, String(v));
    }
    return Object.keys(fieldValues).length;
  }

  async hGetAll(key) {
    const h = this.hashes.get(key);
    if (!h) return {};
    return Object.fromEntries(h.entries());
  }

  async hIncrBy(key, field, delta) {
    if (!this.hashes.has(key)) this.hashes.set(key, new Map());
    const h = this.hashes.get(key);
    const next = Number(h.get(field) || 0) + delta;
    h.set(field, String(next));
    return next;
  }

  async zAdd(key, memberObj) {
    if (!this.zsets.has(key)) this.zsets.set(key, new Map());
    const z = this.zsets.get(key);
    const items = Array.isArray(memberObj) ? memberObj : [memberObj];
    for (const item of items) {
      z.set(item.member, Number(item.score));
    }
    return items.length;
  }

  async zScore(key, member) {
    const z = this.zsets.get(key);
    return z && z.has(member) ? z.get(member) : undefined;
  }

  async zCard(key) {
    const z = this.zsets.get(key);
    return z ? z.size : 0;
  }

  async zRange(key, start, stop) {
    const z = this.zsets.get(key);
    if (!z) return [];
    const sorted = [...z.entries()]
      .map(([member, score]) => ({ member, score }))
      .sort((a, b) => a.score - b.score || a.member.localeCompare(b.member));
    const end = stop < 0 ? sorted.length + stop + 1 : stop + 1;
    return sorted.slice(start, end);
  }
}

/**
 * Deterministic baseline move histogram for cold-start / standalone cohorts,
 * blended transparently with real Redis bucket counts when live solves arrive.
 */
export function buildMoveHistogram(dateStr, par, playerMoves = null, liveBuckets = {}) {
  const rng = mulberry32(hashSeedString(`hist::${dateStr}::${par}`));
  const basePar = 28 + Math.floor(rng() * 12);
  const basePlus1 = 34 + Math.floor(rng() * 14);
  const basePlus2 = 21 + Math.floor(rng() * 10);
  const basePlus3 = 11 + Math.floor(rng() * 7);
  const basePlus4 = 6 + Math.floor(rng() * 5);

  const buckets = [
    { label: `${par} ★`, delta: 0, count: basePar + Number(liveBuckets['0'] || 0) },
    { label: `${par + 1}`, delta: 1, count: basePlus1 + Number(liveBuckets['1'] || 0) },
    { label: `${par + 2}`, delta: 2, count: basePlus2 + Number(liveBuckets['2'] || 0) },
    { label: `${par + 3}`, delta: 3, count: basePlus3 + Number(liveBuckets['3'] || 0) },
    { label: `${par + 4}+`, delta: 4, count: basePlus4 + Number(liveBuckets['4+'] || 0) },
  ];

  const totalSample = buckets.reduce((acc, b) => acc + b.count, 0);
  let percentileTop = 50;

  if (typeof playerMoves === 'number') {
    const playerDelta = Math.max(0, playerMoves - par);
    const bucketIdx = Math.min(4, playerDelta);
    let strictlyFewer = 0;
    for (let i = 0; i < bucketIdx; i++) strictlyFewer += buckets[i].count;
    // Midpoint rank inside own bucket so hitting exact Par ranks Top ~6-12%
    const midRank = strictlyFewer + Math.max(1, Math.round(buckets[bucketIdx].count * 0.38));
    percentileTop = Math.max(1, Math.min(99, Math.round((midRank / totalSample) * 100)));
  }

  return {
    par,
    totalPlayers: totalSample,
    percentileTop,
    buckets: buckets.map((b) => ({
      ...b,
      pct: Math.round((b.count / totalSample) * 100),
      isPlayerBucket:
        typeof playerMoves === 'number'
          ? Math.min(4, Math.max(0, playerMoves - par)) === b.delta
          : false,
    })),
  };
}

export class SignalRelayLeaderboardStore {
  constructor(redis = new MemoryRedisAdapter()) {
    this.redis = redis;
  }

  async getUserStats(userId) {
    const raw = await this.redis.hGetAll(`sr:user:${userId}`);
    return {
      currentStreak: Number(raw.currentStreak || 0),
      maxStreak: Number(raw.maxStreak || 0),
      totalSolved: Number(raw.totalSolved || 0),
      parSolves: Number(raw.parSolves || 0),
      lastSolvedDate: raw.lastSolvedDate || null,
    };
  }

  /**
   * Verifies move replay server-side, updates streak & leaderboard idempotently.
   */
  async submitVerifiedSolve({
    userId,
    username = 'anon',
    dateStr,
    moves,
    elapsedMs = 30000,
    lang = 'en',
  }) {
    if (!userId || typeof userId !== 'string') {
      return { ok: false, reason: 'MISSING_USER_ID' };
    }

    const verification = verifySolutionReplay(dateStr, moves);
    if (!verification.valid) {
      return { ok: false, reason: verification.reason, verification };
    }

    const cleanElapsed = Math.max(500, Math.min(3600000, Math.floor(Number(elapsedMs) || 30000)));
    // Composite ascending score: moves * 10_000_000 + elapsedMs (lower is better!)
    const compositeScore = verification.moveCount * 10000000 + cleanElapsed;

    const receiptKey = `sr:solve:${dateStr}:${userId}`;
    const existingReceipt = await this.redis.hGetAll(receiptKey);
    const firstSolveToday = !existingReceipt.moveCount;

    let stats = await this.getUserStats(userId);

    if (firstSolveToday) {
      const yesterday = addUtcDays(dateStr, -1);
      const nextStreak =
        stats.lastSolvedDate === yesterday
          ? stats.currentStreak + 1
          : stats.lastSolvedDate === dateStr
            ? stats.currentStreak
            : 1;
      const nextMax = Math.max(stats.maxStreak, nextStreak);
      const nextTotal = stats.totalSolved + 1;
      const nextParSolves =
        stats.parSolves + (verification.deltaFromPar <= 0 ? 1 : 0);

      await this.redis.hSet(`sr:user:${userId}`, {
        username,
        currentStreak: nextStreak,
        maxStreak: nextMax,
        totalSolved: nextTotal,
        parSolves: nextParSolves,
        lastSolvedDate: dateStr,
      });

      const bucketField =
        verification.deltaFromPar >= 4
          ? '4+'
          : String(Math.max(0, verification.deltaFromPar));
      await this.redis.hIncrBy(`sr:hist:${dateStr}`, bucketField, 1);

      await this.redis.hSet(receiptKey, {
        moveCount: verification.moveCount,
        elapsedMs: cleanElapsed,
        replayHash: verification.replayHash,
        bestComposite: compositeScore,
      });
      await this.redis.zAdd(`sr:lb:${dateStr}`, {
        member: `${userId}:${username}`,
        score: compositeScore,
      });

      stats = {
        currentStreak: nextStreak,
        maxStreak: nextMax,
        totalSolved: nextTotal,
        parSolves: nextParSolves,
        lastSolvedDate: dateStr,
      };
    } else {
      // Idempotent repeat submission: never double-count streak/histogram; only improve best score
      const prevBest = Number(existingReceipt.bestComposite || Infinity);
      if (compositeScore < prevBest) {
        await this.redis.hSet(receiptKey, {
          moveCount: verification.moveCount,
          elapsedMs: cleanElapsed,
          replayHash: verification.replayHash,
          bestComposite: compositeScore,
        });
        await this.redis.zAdd(`sr:lb:${dateStr}`, {
          member: `${userId}:${username}`,
          score: compositeScore,
        });
        if (
          verification.deltaFromPar <= 0 &&
          Number(existingReceipt.moveCount) > verification.par
        ) {
          stats.parSolves += 1;
          await this.redis.hSet(`sr:user:${userId}`, {
            parSolves: stats.parSolves,
          });
        }
      }
    }

    const liveBuckets = await this.redis.hGetAll(`sr:hist:${dateStr}`);
    const effectiveMoves = firstSolveToday
      ? verification.moveCount
      : Math.min(verification.moveCount, Number(existingReceipt.moveCount));

    const histogram = buildMoveHistogram(
      dateStr,
      verification.par,
      effectiveMoves,
      liveBuckets
    );

    const topEntriesRaw = await this.redis.zRange(`sr:lb:${dateStr}`, 0, 9);
    const topLeaderboard = topEntriesRaw.map((entry, idx) => {
      const sep = entry.member.indexOf(':');
      const uname = sep >= 0 ? entry.member.slice(sep + 1) : entry.member;
      const movesScore = Math.floor(entry.score / 10000000);
      const ms = entry.score % 10000000;
      return {
        rank: idx + 1,
        username: uname,
        moveCount: movesScore,
        elapsedMs: ms,
      };
    });

    const shareText = formatShareCard(verification, {
      lang,
      streak: stats.currentStreak,
      percentileTop: histogram.percentileTop,
    });

    return {
      ok: true,
      idempotentRepeat: !firstSolveToday,
      verification,
      streak: stats,
      histogram,
      topLeaderboard,
      shareText,
    };
  }
}
