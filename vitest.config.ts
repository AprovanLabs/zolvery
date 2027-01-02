import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

const DATA = 'virtual:zolvery-data:';
const reader = resolve('packages/kit/src/compile/data.ts');
const ART = 'virtual:zolvery-art:';
const artReader = resolve('packages/kit/src/compile/art.ts');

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
    {
      // Hands tests the data files of the games they import.
      name: 'zolvery-data',
      resolveId: (id) => (id.startsWith(DATA) || id.startsWith(ART) ? `\0${id}` : null),
      load(id) {
        if (id.startsWith(`\0${ART}`)) {
          const dir = JSON.stringify(id.slice(ART.length + 1));
          return `import { artNames, readArt } from ${JSON.stringify(artReader)};
import { attachArt } from 'zolvery/runtime';
export const attach = (mini) => {
  const names = artNames(readArt(${dir}));
  if (names.length) attachArt(mini, names);
};`;
        }
        if (!id.startsWith(`\0${DATA}`)) return null;
        const dir = JSON.stringify(id.slice(DATA.length + 1));
        return `import { readData } from ${JSON.stringify(reader)};
import { attachData } from 'zolvery/runtime';
let files;
const read = () => (files ??= readData(${dir}));
attachData(null, read);
export const attach = (game) => attachData(game, read);`;
      },
      transform(code, id) {
        // Tells a mini view which pictures its game keeps in `art/`.
        if (/\/games\/[^/]+\/mini\.[jt]s$/.test(id)) {
          return `${code.replace(/export default /, 'const __mini = ')}
import { attach as __attach } from ${JSON.stringify(ART + dirname(id))};
__attach(__mini);
export default __mini;
`;
        }
        if (!/\/games\/[^/]+\/game\.[jt]sx?$/.test(id)) return null;
        const dir = dirname(id);
        if (!existsSync(`${dir}/data`)) return null;
        return `${code}\nimport { attach as __attach } from ${JSON.stringify(DATA + dir)};\n__attach(game);\n`;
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
      'scripts/**/*.test.ts',
      'deploy/**/*.test.ts',
      'vendor/**/*.test.ts',
    ],
  },
});
