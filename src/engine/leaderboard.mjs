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
    this.versions = new Map();
  }

  markChanged(key) {
    this.versions.set(key, (this.versions.get(key) || 0) + 1);
  }

  // Mirror WATCH / MULTI for local games and tests sharing this adapter.
  async watch(...keys) {
    const versions = keys.map((key) => this.versions.get(key));
    const writes = [];
    const command = (method) => (...args) => writes.push(() => this[method](...args));
    return {
      multi() {},
      unwatch() {},
      discard() { writes.length = 0; },
      hSet: command('hSet'),
      hIncrBy: command('hIncrBy'),
      zAdd: command('zAdd'),
      exec: async () => {
        if (keys.some((key, i) => this.versions.get(key) !== versions[i])) return [];
        // Each in-memory write mutates synchronously before it returns its promise.
        return Promise.all(writes.map((write) => write()));
      },
    };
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
    this.markChanged(key);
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
    this.markChanged(key);
    return next;
  }

  async zAdd(key, memberObj) {
    if (!this.zsets.has(key)) this.zsets.set(key, new Map());
    const z = this.zsets.get(key);
    const items = Array.isArray(memberObj) ? memberObj : [memberObj];
    for (const item of items) {
      z.set(item.member, Number(item.score));
    }
    this.markChanged(key);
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

  // Only the ends of each contiguous run need lengths. Older stored solves
  // predate this index, so recover a missing boundary from their actual receipts.
  async adjacentRun(userId, day, direction, stats) {
    const neighbor = addUtcDays(day, direction);
    const known = await this.redis.hGet(`sr:runs:${userId}`, neighbor);
    if (known !== undefined && known !== null) return Number(known);
    if (direction === -1 && neighbor === stats.lastSolvedDate) return stats.currentStreak;
    if (direction === 1 && stats.lastSolvedDate && stats.currentStreak > 0 &&
        neighbor === addUtcDays(stats.lastSolvedDate, 1 - stats.currentStreak)) {
      return stats.currentStreak;
    }
    let length = 0;
    let date = neighbor;
    while (await this.redis.hGet(`sr:solve:${date}:${userId}`, 'moveCount')) {
      length += 1;
      date = addUtcDays(date, direction);
    }
    return length;
  }

  async recordSolve(userId, username, verified, elapsedMs, score) {
    const day = verified.dateStr;
    const userKey = `sr:user:${userId}`;
    const receiptKey = `sr:solve:${day}:${userId}`;
    const histKey = `sr:hist:${day}`;
    const bucket = (moves) => moves - verified.par >= 4 ? '4+' : String(Math.max(0, moves - verified.par));

    // The receipt and the aggregate must commit together, even across server instances.
    for (let attempt = 0; attempt < 5; attempt++) {
      const tx = await this.redis.watch(userKey, receiptKey);
      let queued = false;
      let executing = false;
      try {
        const [receipt, stats] = await Promise.all([
          this.redis.hGetAll(receiptKey), this.getUserStats(userId),
        ]);
        const first = !receipt.moveCount;
        if (!first && score >= Number(receipt.bestComposite)) {
          await tx.unwatch();
          return { first, stats, moves: Number(receipt.moveCount) };
        }

        let boundaries;
        if (first) {
          const [left, right] = await Promise.all([
            this.adjacentRun(userId, day, -1, stats), this.adjacentRun(userId, day, 1, stats),
          ]);
          const length = left + 1 + right;
          const last = addUtcDays(day, right);
          boundaries = { [addUtcDays(day, -left)]: String(length), [last]: String(length) };
          stats.totalSolved += 1;
          stats.maxStreak = Math.max(stats.maxStreak, length);
          if (!stats.lastSolvedDate || last >= stats.lastSolvedDate) {
            stats.currentStreak = length;
            stats.lastSolvedDate = last;
          }
        }
        if (verified.moveCount <= verified.par && (first || Number(receipt.moveCount) > verified.par)) {
          stats.parSolves += 1;
        }

        await tx.multi();
        queued = true;
        if (first) await tx.hSet(`sr:runs:${userId}`, boundaries);
        if (first || bucket(Number(receipt.moveCount)) !== bucket(verified.moveCount)) {
          if (!first) await tx.hIncrBy(histKey, bucket(Number(receipt.moveCount)), -1);
          await tx.hIncrBy(histKey, bucket(verified.moveCount), 1);
        }
        // Devvit hash values travel over protobuf as strings.
        const statsFields = Object.fromEntries(Object.entries(stats).map(([key, value]) => [key, String(value)]));
        await tx.hSet(userKey, { ...statsFields, username });
        await tx.hSet(receiptKey, {
          moveCount: String(verified.moveCount), elapsedMs: String(elapsedMs),
          replayHash: verified.replayHash, bestComposite: String(score),
        });
        await tx.zAdd(`sr:lb:${day}`, { member: `${userId}:${username}`, score });
        executing = true;
        const result = await tx.exec();
        if (result?.length && result[0] !== null) return { first, stats, moves: verified.moveCount };
      } catch (error) {
        if (!executing) {
          if (queued) await tx.discard();
          else await tx.unwatch();
        }
        // Other Redis failures must stay visible. A later replay can reconcile an uncertain commit.
        if (!executing || !/watched key|transaction (?:was )?(?:aborted|conflict)|redis: transaction failed/i.test(String(error))) {
          throw error;
        }
      }
    }
    return null;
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

    const recorded = await this.recordSolve(userId, username, verification, cleanElapsed, compositeScore);
    if (!recorded) return { ok: false, reason: 'RETRY_SAVE' };
    const { first: firstSolveToday, moves: effectiveMoves, stats } = recorded;
    const liveBuckets = await this.redis.hGetAll(`sr:hist:${dateStr}`);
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
