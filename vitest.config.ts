import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [
    {
      // Games import `.txt` data as text, as the game compiler loads it.
      name: 'zolvery-text',
      enforce: 'pre',
      load(id) {
        if (!id.endsWith('.txt')) return null;
        return `export default ${JSON.stringify(readFileSync(id, 'utf8'))};`;
      },
    },
  ],
  test: {
    // Tests that compile games or run the sandbox slow down when every core is busy.
    testTimeout: 20_000,
    hookTimeout: 30_000,
    include: [
      'apps/**/*.test.{ts,tsx}',
      'packages/**/*.test.{ts,tsx}',
      'games/**/*.test.{ts,tsx}',
      'deploy/**/*.test.ts',
      'vendor/**/*.test.ts',
    ],
  },
});
