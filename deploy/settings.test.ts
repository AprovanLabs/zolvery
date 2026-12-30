import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const read = (f: string) => readFileSync(join(import.meta.dirname, f), 'utf8');

it('documents every setting the server and Compose read', () => {
  const src = join(import.meta.dirname, '../apps/server/src');
  const code = readdirSync(src, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
    .map((f) => readFileSync(join(src, f), 'utf8'))
    .join('\n');
  const names = new Set([
    ...[...code.matchAll(/\benv\.([A-Z][A-Z0-9_]+)/g)].map((m) => m[1]),
    ...[...read('compose.yml').matchAll(/\$\{([A-Z_]+)/g)].map((m) => m[1]),
  ]);
  const readme = read('README.md');
  expect(names.size).toBeGreaterThan(10);
  expect([...names].filter((n) => !readme.includes(`\`${n}\``))).toEqual([]);
});

it('starts the image with the flags of pnpm start', () => {
  const start: string = JSON.parse(read('../package.json')).scripts.start;
  const dockerfile = read('Dockerfile');
  for (const flag of start.match(/--[\w-]+=\d+|MALLOC_ARENA_MAX=\d+/g)!)
    expect(dockerfile).toContain(flag);
});

it('targets the apex everywhere', () => {
  const host = 'zolvery.com';
  expect(read('zolvery.env.example')).toMatch(new RegExp(`^ORIGIN=https://${host}$`, 'm'));
  expect(read('zolvery.caddy')).toMatch(new RegExp(`^${host}(, frames.${host})? \\{`, 'm'));
  expect(JSON.parse(read('../apps/android/twa-manifest.json')).host).toBe(host);
});
