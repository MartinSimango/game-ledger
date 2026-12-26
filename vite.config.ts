import { defineConfig } from 'vite';

// `npm run dev:sync` sets SYNC=1 so the dev server forwards /api to the sync server.
const sync = process.env.SYNC === '1';

export default defineConfig({
  base: './',
  server: sync
    ? { proxy: { '/api': { target: 'http://127.0.0.1:3001', changeOrigin: true } } }
    : {},
});
