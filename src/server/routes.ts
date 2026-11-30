import type { Context, reddit as redditClient, redis as redisClient, settings as settingsClient } from '@devvit/web/server';
import { createDevvitBridgeHandler } from '../devvit/server.mjs';
import { formatShareCard, formatUtcDate, generateDailyPuzzle, isValidDateStr, verifySolutionReplay } from '../engine/index.mjs';

type Services = {
  getContext: () => Pick<Context, 'postData' | 'postId' | 'username' | 'userId'>;
  reddit: Pick<typeof redditClient, 'submitCustomPost' | 'submitComment'>;
  redis: typeof redisClient;
  settings: Pick<typeof settingsClient, 'get'>;
  now?: () => Date;
};

type GameMessage = { type?: unknown; dateStr?: unknown; moves?: unknown; lang?: unknown };

export function createGameHandler({ getContext, reddit, redis, settings, now = () => new Date() }: Services) {
  const bridge = createDevvitBridgeHandler({ redis });

  async function createDailyPost() {
    const dateStr = formatUtcDate(now());
    const key = 'sr:daily-posts';
    if (!await redis.hSetNX(key, dateStr, 'pending')) {
      return redis.hGet(key, dateStr);
    }
    const { size, par } = generateDailyPuzzle(dateStr);
    // Keep a pending marker on an ambiguous remote result; avoid posting twice.
    const post = await reddit.submitCustomPost({
      title: `Signal Relay #${dateStr} · ${size}×${size} Daily Circuit (Par ${par})`,
      entry: 'default',
      postData: { dateStr },
    });
    await redis.hSet(key, { [dateStr]: post.id });
    return post.id;
  }

  async function game(request: Request) {
    const ctx = getContext();
    if (!ctx.postId) return Response.json({ error: 'POST_REQUIRED' }, { status: 400 });

    let msg: GameMessage;
    try {
      const body: unknown = await request.json();
      if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new TypeError();
      msg = body;
    } catch {
      return Response.json({ error: 'INVALID_JSON' }, { status: 400 });
    }
    const postDate = ctx.postData?.dateStr;
    const dateStr = typeof postDate === 'string' && isValidDateStr(postDate) ? postDate : formatUtcDate(now());
    if (msg?.dateStr !== dateStr) return Response.json({ error: 'WRONG_POST_DATE' }, { status: 400 });
    if (msg.type === 'SR_WEBVIEW_READY' || msg.type === 'SR_SUBMIT_SOLVE') {
      if (msg.type === 'SR_SUBMIT_SOLVE' && !ctx.userId) return Response.json({ error: 'LOGIN_REQUIRED' }, { status: 401 });
      return Response.json(await bridge.handleMessage(msg, ctx));
    }
    if (msg.type !== 'SR_SHARE_COMMENT') return Response.json({ error: 'UNKNOWN_MESSAGE' }, { status: 400 });
    if (!ctx.userId) return Response.json({ error: 'LOGIN_REQUIRED' }, { status: 401 });
    const verified = verifySolutionReplay(dateStr, msg.moves);
    if (!verified.valid) return Response.json({ error: 'VERIFIED_SOLVE_REQUIRED' }, { status: 400 });

    const key = `sr:shared:${ctx.postId}`;
    if (!await redis.hSetNX(key, ctx.userId, 'pending')) {
      const state = await redis.hGet(key, ctx.userId);
      return Response.json({ type: 'SR_COMMENT_POSTED', ok: state === 'sent' });
    }
    const card = formatShareCard(verified, { lang: msg.lang === 'zh' ? 'zh' : 'en', includeStats: false });
    await reddit.submitComment({ id: ctx.postId, text: card.split('\n').join('\n\n') });
    await redis.hSet(key, { [ctx.userId]: 'sent' });
    return Response.json({ type: 'SR_COMMENT_POSTED', ok: true });
  }

  return async function handle(request: Request): Promise<Response> {
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
    switch (new URL(request.url).pathname) {
      case '/api/game':
        return game(request);
      case '/internal/menu/create': {
        const id = await createDailyPost();
        const action = id && id !== 'pending'
          ? { navigateTo: `https://www.reddit.com/comments/${id.replace(/^t3_/, '')}/` }
          : { showToast: 'A post was already requested. Check the subreddit before trying again.' };
        return Response.json(action);
      }
      case '/internal/scheduler/daily':
        if (await settings.get('autoPost') === true) await createDailyPost();
        return Response.json({});
      default:
        return new Response(null, { status: 404 });
    }
  };
}
