import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { TIP_URL } from '../apps/web/src/tips/link';

const { host } = new URL(TIP_URL);

const SKIP = new Set(['node_modules', 'build', '.gradle', 'dist']);

function* sources(dir: string): Generator<string> {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, e.name);
    if (e.isDirectory()) {
      if (!SKIP.has(e.name)) yield* sources(path);
    } else if (/\.(tsx?|m?js|swift|java|kt|html|xml|json|md)$/.test(e.name)) yield path;
  }
}

it('keeps the tip link in the one feature that phone apps leave out', () => {
  const found = ['apps', 'packages']
    .flatMap((d) => [...sources(d)])
    .filter((f) => readFileSync(f, 'utf8').toLowerCase().includes(host));
  expect(found).toEqual([join('apps', 'web', 'src', 'tips', 'link.ts')]);
});

it('links to the same tip page from the README', () => {
  const links = readFileSync('README.md', 'utf8').match(/https?:\/\/[^\s)"<>]+/g) ?? [];
  expect(links.filter((l) => URL.parse(l)?.host === host)).toEqual([TIP_URL]);
});

it('shows the tip link in the README with a logo kept in the repository', () => {
  const readme = readFileSync('README.md', 'utf8');
  const [, logo, label] =
    new RegExp(`<a href="${TIP_URL}"><img src="([^"]+)" alt="([^"]+)"`).exec(readme) ?? [];
  expect(label).toBe('Buy me a coffee');
  expect(logo && existsSync(logo)).toBe(true);
});
