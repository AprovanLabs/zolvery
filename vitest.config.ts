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
    include: [
      'apps/**/*.test.{ts,tsx}',
      'packages/**/*.test.{ts,tsx}',
      'games/**/*.test.{ts,tsx}',
      'deploy/**/*.test.ts',
      'vendor/**/*.test.ts',
    ],
  },
});
