import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

const resolvePath = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@core': resolvePath('./src/core'),
      '@ai': resolvePath('./src/ai'),
      '@editor': resolvePath('./src/editor'),
      '@render': resolvePath('./src/render'),
      '@ui': resolvePath('./src/ui'),
    },
  },
  server: {
    port: 5173,
    // The AI key proxy is opt-in and dev-only; see tools/proxy/server.mjs.
    proxy: {
      '/api/ai': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
      },
    },
  },
  build: {
    target: 'es2022',
    sourcemap: true,
  },
});
