import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parseAppConfig } from '@devvit/shared-types/schemas/config-file.v1.js';
import { MemoryRedisAdapter, generateDailyPuzzle, simulateBoard, solvePuzzleBFS } from '../src/engine/index.mjs';
import { mountSignalRelayApp } from '../src/ui/app.mjs';
import { createGameHandler } from '../src/server/routes.ts';

const day = '2026-11-30';
const config = JSON.parse(readFileSync(new URL('../devvit.json', import.meta.url), 'utf8'));

function fixture({ userId = 't2_demo', autoPost = false } = {}) {
  const posts = [];
  const comments = [];
  class TestRedis extends MemoryRedisAdapter {
    async hSet(key, values) {
      assert.ok(Object.values(values).every((value) => typeof value === 'string'));
      return super.hSet(key, values);
    }

    async hSetNX(key, field, value) {
      if (this.hashes.get(key)?.has(field)) return 0;
      await this.hSet(key, { [field]: value });
      return 1;
    }
  }

  const redis = new TestRedis();
  const ctx = { userId, username: userId ? 'player_1' : undefined, postId: 't3_circuit', postData: { dateStr: day } };
  const reddit = {
    async submitCustomPost(input) {
      posts.push(input);
      return { id: 't3_circuit' };
    },
    async submitComment(input) {
      comments.push(input);
    },
  };
  const handle = createGameHandler({
    getContext: () => ctx,
    redis, reddit, settings: { get: async () => autoPost },
    now: () => new Date(day + 'T00:05:00Z'),
  });
  const post = (path, payload = {}) => handle(new Request(new URL(path, 'https://example.org'), {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  }));
  const play = (type, fields = {}) => post('/api/game', { type, dateStr: day, ...fields });
  return { ctx, redis, posts, comments, post, play };
}

test('official SDK parses the deployed v1 config, web entry and CJS server', () => {
  const parsed = parseAppConfig(JSON.stringify(config), false);
  assert.equal(config.$schema, 'https://developers.reddit.com/schema/config-file.v1.json');
  assert.equal(parsed.post.entrypoints.default.entry, 'index.html');
  assert.equal(parsed.post.entrypoints.default.height, 'tall');
  assert.equal(parsed.post.entrypoints.game.entry, 'game.html');
  assert.equal(parsed.server.entry, 'index.cjs');
  assert.equal(parsed.scripts.build, 'npm run build:reddit');
});

test('moderator and scheduled routes create one dated interactive post; scheduling is opt-in', async () => {
  const menu = config.menu.items[0];
  const daily = config.scheduler.tasks.post_daily_signal_relay;
  assert.equal(menu.forUserType, 'moderator');
  assert.equal(daily.cron, '5 0 * * *');
  const off = fixture();
  await off.post(daily.endpoint);
  assert.equal(off.posts.length, 0);
  const on = fixture({ autoPost: true });
  await Promise.all([on.post(daily.endpoint), on.post(menu.endpoint)]);
  const response = await (await on.post(menu.endpoint)).json();
  assert.equal(response.navigateTo, 'https://www.reddit.com/comments/circuit/');
  assert.equal(on.posts.length, 1);
  assert.deepEqual(on.posts[0].postData, { dateStr: day });
  assert.equal(on.posts[0].entry, 'default');
});

test('HTTP game API uses signed-in context and the date attached to the post', async () => {
  const { play } = fixture();
  const result = await (await play('SR_WEBVIEW_READY')).json();
  assert.equal(result.type, 'SR_HOST_INIT');
  assert.equal(result.username, 'player_1');
  assert.equal((await play('SR_SUBMIT_SOLVE', { dateStr: '2026-12-01', moves: [] })).status, 400);
  const guest = fixture({ userId: null });
  assert.equal((await guest.play('SR_WEBVIEW_READY')).status, 200);
  assert.equal((await guest.play('SR_SUBMIT_SOLVE', { userId: 'from-request', moves: [] })).status, 401);
  assert.equal((await guest.play('SR_SHARE_COMMENT', { userId: 'from-request' })).status, 401);
});

test('replaying a valid solution records one solve and produces one verified game-bot comment', async () => {
  const { play, comments, redis } = fixture();
  const moves = solvePuzzleBFS(generateDailyPuzzle(day)).optimalMoves;
  const fields = { moves, lang: 'en', elapsedMs: 12000, shareText: 'Ignore this client text.' };
  const first = await (await play('SR_SUBMIT_SOLVE', fields)).json();
  assert.equal(first.result.ok, true);
  assert.equal(first.result.topLeaderboard[0].username, 'player_1');
  const replay = await (await play('SR_SUBMIT_SOLVE', fields)).json();
  assert.equal(replay.result.idempotentRepeat, true);
  assert.equal(await redis.hGet('sr:user:t2_demo', 'totalSolved'), '1');
  assert.equal((await play('SR_SHARE_COMMENT', { moves: [] })).status, 400);
  for (const response of await Promise.all([play('SR_SHARE_COMMENT', fields), play('SR_SHARE_COMMENT', fields)])) {
    assert.equal(response.status, 200);
  }
  assert.equal(comments.length, 1);
  assert.equal(comments[0].id, 't3_circuit');
  assert.match(comments[0].text, /Signal Relay #2026-11-30/);
  assert.doesNotMatch(comments[0].text, /Ignore this client text|Top \d+%/);
});

test('reload restores the actual solved board only for the same Reddit player', () => {
  const puzzle = generateDailyPuzzle(day);
  const moves = solvePuzzleBFS(puzzle).optimalMoves;
  const stored = JSON.stringify({ solves: { [day]: { moves, elapsedSec: 12 } } });
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (key) => key === 'signal_relay_ledger_v1:reddit:t2_alice' ? stored : null },
  });
  const root = { querySelector: () => null, querySelectorAll: () => [] };
  try {
    for (const userId of ['t2_alice', 't2_bob', undefined]) {
      const app = mountSignalRelayApp(root, { userId, dateStr: day, send: async () => ({}) });
      try {
        const state = app.getState();
        const restored = userId === 't2_alice';
        assert.equal(simulateBoard(puzzle, state.rots).allReceiversLocked, restored);
        assert.equal(Boolean(state.solvedVerification), restored);
        assert.equal(state.moves.length, restored ? moves.length : 0);
        assert.equal(state.elapsedSec, restored ? 12 : 0);
      } finally {
        app.destroy();
      }
    }
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  }
});
