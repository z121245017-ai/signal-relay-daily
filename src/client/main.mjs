import { context } from '@devvit/web/client';
import { mountSignalRelayApp } from '../ui/app.mjs';
import '../ui/styles.css';

const redditHost = context?.postId ? {
  dateStr: context.postData?.dateStr,
  userId: context.userId,
  async send(message) {
    const response = await fetch('/api/game', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(message),
    });
    if (!response.ok) throw new Error('Game request failed');
    return response.json();
  },
} : null;

mountSignalRelayApp(document.getElementById('app'), redditHost);
