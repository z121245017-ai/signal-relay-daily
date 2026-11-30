/**
 * Portable Devvit Server Handler for Signal Relay Daily.
 * Validates move replays server-side (`verifySolutionReplay`), persists streaks &
 * leaderboards in Devvit Redis (`SignalRelayLeaderboardStore`), and formats spoiler-free comments.
 */

import {
  SignalRelayLeaderboardStore,
  formatUtcDate,
  generateDailyPuzzle,
} from '../engine/index.mjs';

export function createDevvitBridgeHandler({ redis, reddit = null }) {
  const store = new SignalRelayLeaderboardStore(redis);

  async function handleMessage(msg, contextMeta = {}) {
    const userId = contextMeta.userId;
    const username = contextMeta.username || 'redditor';
    const postId = contextMeta.postId || null;

    if (!msg || typeof msg !== 'object') {
      return { type: 'SR_ERROR', reason: 'INVALID_MESSAGE' };
    }

    if (msg.type === 'SR_WEBVIEW_READY') {
      const dateStr = msg.dateStr || formatUtcDate(new Date());
      const streak = userId ? await store.getUserStats(userId) : null;
      const topRaw = await redis.zRange(`sr:lb:${dateStr}`, 0, 9);
      const topLeaderboard = (topRaw || []).map((entry, idx) => {
        const sep = entry.member.indexOf(':');
        const uname = sep >= 0 ? entry.member.slice(sep + 1) : entry.member;
        return {
          rank: idx + 1,
          username: uname,
          moveCount: Math.floor(entry.score / 10000000),
          elapsedMs: entry.score % 10000000,
        };
      });
      return {
        type: 'SR_HOST_INIT',
        dateStr,
        username,
        streak,
        topLeaderboard,
      };
    }

    if (msg.type === 'SR_SUBMIT_SOLVE') {
      const result = await store.submitVerifiedSolve({
        userId,
        username,
        dateStr: msg.dateStr,
        moves: msg.moves,
        elapsedMs: msg.elapsedMs,
        lang: msg.lang || 'en',
      });
      return {
        type: 'SR_SUBMIT_ACK',
        result,
      };
    }

    if (msg.type === 'SR_SHARE_COMMENT') {
      if (reddit && postId && typeof msg.shareText === 'string' && msg.shareText.length <= 600) {
        await reddit.submitComment({
          id: postId,
          text: msg.shareText,
        });
        return { type: 'SR_COMMENT_POSTED', ok: true };
      }
      return { type: 'SR_COMMENT_POSTED', ok: false, reason: 'REDDIT_API_UNAVAILABLE' };
    }

    if (msg.type === 'SR_DAILY_METADATA') {
      const dateStr = msg.dateStr || formatUtcDate(new Date());
      const p = generateDailyPuzzle(dateStr);
      return {
        type: 'SR_DAILY_METADATA_OK',
        dateStr,
        puzzleNumber: p.puzzleNumber,
        size: p.size,
        par: p.par,
      };
    }

    return { type: 'SR_ERROR', reason: 'UNKNOWN_MESSAGE_TYPE' };
  }

  return { store, handleMessage };
}
