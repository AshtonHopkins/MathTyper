import { defineConfig } from 'vitest/config';
import { fileURLToPath, URL } from 'node:url';

const resolvePath = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@core': resolvePath('./src/core'),
      '@ai': resolvePath('./src/ai'),
      '@editor': resolvePath('./src/editor'),
      '@render': resolvePath('./src/render'),
      '@ui': resolvePath('./src/ui'),
    },
  },
  test: {
    // Core compiler tests are pure Node. DOM tests opt in per-file with
    //   // @vitest-environment jsdom
    environment: 'node',
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx', 'src/**/*.test.ts'],
    exclude: ['e2e/**', 'node_modules/**'],
    reporters: ['default'],
  },
});
