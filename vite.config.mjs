import { devvit } from '@devvit/start/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [devvit({
    client: { build: { sourcemap: false, emptyOutDir: true } },
    server: { build: { sourcemap: false, emptyOutDir: true } },
  })],
});
