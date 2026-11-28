/**
 * Reddit Devvit Interactive Post Adapter (`@devvit/public-api`).
 *
 * Mounts Signal Relay (`docs/index.html`) inside a Reddit Interactive Post WebView,
 * runs server-side move-replay anti-cheat validation against Devvit Redis, schedules
 * automatic daily UTC puzzle posts, and lets players share spoiler-free Emoji grids!
 */

import { Devvit, useState, useWebView } from '@devvit/public-api';
import { formatUtcDate, generateDailyPuzzle } from '../engine/index.mjs';
import { createDevvitBridgeHandler } from './server.mjs';

Devvit.configure({
  redditAPI: true,
  redis: true,
});

// Daily UTC 00:05 automatic puzzle post job
Devvit.addSchedulerJob({
  name: 'post_daily_signal_relay',
  onRun: async (_event, context) => {
    const sub = await context.reddit.getCurrentSubreddit();
    const today = formatUtcDate(new Date());
    const puzzle = generateDailyPuzzle(today);
    await context.reddit.submitPost({
      subredditName: sub.name,
      title: `⚡ Signal Relay #${today} · ${puzzle.size}×${puzzle.size} Daily Circuit (Par ${puzzle.par})`,
      preview: (
        <vstack alignment="center middle" height="100%" padding="large" backgroundColor="#13171d">
          <text size="xlarge" weight="bold" color="#fbbf24">SIGNAL RELAY // #{today}</text>
          <spacer size="small" />
          <text size="medium" color="#cbd5e1">Loading {puzzle.size}×{puzzle.size} Tactile Circuit Matrix…</text>
        </vstack>
      ),
    });
  },
});

// Moderator one-click menu item to launch Today's Daily Interactive Post
Devvit.addMenuItem({
  label: "Post Today's Signal Relay Circuit",
  location: 'subreddit',
  forUserType: 'moderator',
  onPress: async (_event, context) => {
    const sub = await context.reddit.getCurrentSubreddit();
    const today = formatUtcDate(new Date());
    const puzzle = generateDailyPuzzle(today);
    const post = await context.reddit.submitPost({
      subredditName: sub.name,
      title: `⚡ Signal Relay #${today} · ${puzzle.size}×${puzzle.size} Daily Circuit (Par ${puzzle.par})`,
      preview: (
        <vstack alignment="center middle" height="100%" padding="large" backgroundColor="#13171d">
          <text size="xlarge" weight="bold" color="#fbbf24">SIGNAL RELAY // #{today}</text>
        </vstack>
      ),
    });
    context.ui.showToast(`Published Signal Relay #${today}!`);
    context.ui.navigateTo(post);
  },
});

Devvit.addCustomPostType({
  name: 'Signal Relay Daily Circuit',
  height: 'tall',
  render: (context) => {
    const today = formatUtcDate(new Date());
    const [summary] = useState(async () => {
      const p = generateDailyPuzzle(today);
      const user = await context.reddit.getCurrentUser();
      const rawStats = user
        ? await context.redis.hGetAll(`sr:user:${user.id}`)
        : {};
      return {
        dateStr: today,
        size: p.size,
        par: p.par,
        username: user?.username || 'redditor',
        userId: user?.id || 'anon',
        streak: Number(rawStats?.currentStreak || 0),
      };
    });

    const webView = useWebView({
      url: 'index.html?devvit=1',
      onMessage: async (message, wv) => {
        const bridge = createDevvitBridgeHandler({
          redis: context.redis,
          reddit: context.reddit,
        });
        const response = await bridge.handleMessage(message, {
          userId: summary.userId,
          username: summary.username,
          postId: context.postId,
        });
        wv.postMessage(response);
      },
    });

    return (
      <vstack
        alignment="center middle"
        height="100%"
        width="100%"
        padding="large"
        backgroundColor="#13171d"
        gap="medium"
      >
        <text size="small" color="#94a3b8">TP-SR // DAILY DETERMINISTIC CIRCUIT</text>
        <text size="xxlarge" weight="bold" color="#f8fafc">⚡ SIGNAL RELAY</text>
        <hstack gap="medium" alignment="center middle">
          <text size="medium" color="#fbbf24">#{summary.dateStr}</text>
          <text size="medium" color="#38bdf8">{summary.size}×{summary.size} Matrix</text>
          <text size="medium" color="#34d399">Par {summary.par} Moves</text>
        </hstack>
        <text size="small" color="#cbd5e1">
          Rotate directional waveguides, splitters, phase inverters &amp; AND/XOR gates to lock all RX docks.
        </text>
        {summary.streak > 0 ? (
          <text size="small" color="#fbbf24">🔥 Active Streak: {summary.streak} day(s)</text>
        ) : null}
        <spacer size="small" />
        <button appearance="primary" onPress={() => webView.mount()}>
          Launch Today&apos;s Circuit
        </button>
      </vstack>
    );
  },
});

export default Devvit;
