import { serve } from '@hono/node-server';
import { context, createServer, getServerPort, reddit, redis, settings } from '@devvit/web/server';
import { createGameHandler } from './routes.ts';

const handle = createGameHandler({ getContext: () => context, reddit, redis, settings });
serve({ fetch: handle, createServer, port: getServerPort() });
