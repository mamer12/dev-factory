import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { isSameUser } from './server/same-user.ts';

/** While developing, requests reach the server through this one, so it has to ask who is there itself. */
const onlyMe: Plugin = {
  name: 'only-me',
  configureServer: ({ middlewares, httpServer }) => {
    middlewares.use((req, res, next) => { isSameUser(req.socket).then((isMe) => { if (isMe) next(); else { res.statusCode = 403; res.end(); } }, next); });
    if (!httpServer) return;
    // The line that sends new code to the page does not pass through the check above.
    const answer = httpServer.listeners('upgrade');
    httpServer.removeAllListeners('upgrade');
    httpServer.on('upgrade', (req, socket, head) => {
      isSameUser(req.socket).then((isMe) => { if (isMe) for (const go of answer) go.call(httpServer, req, socket, head); else socket.destroy(); }, () => socket.destroy());
    });
  },
};

export default defineConfig({
  root: 'web',
  plugins: [onlyMe, react()],
  build: { outDir: '../dist', emptyOutDir: true, chunkSizeWarningLimit: 1200 },
  server: { host: '127.0.0.1', port: 4881, strictPort: true, proxy: { '/api': 'http://127.0.0.1:4880' } },
  test: {
    root: '.', include: ['tests/**/*.test.ts'], maxWorkers: 4,
    coverage: { include: ['server/**', 'web/src/town/{plan,seating,walk,spread}.ts', 'web/src/find.ts'], exclude: ['server/main.ts'] },
  },
});
