import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

interface Vendored {
  version: string;
  file: string;
  source: string;
  sha256: string;
}

const json = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
const list: Record<string, Vendored> = json('vendor/packages.json');
const lock = readFileSync('pnpm-lock.yaml', 'utf8');
const hash = (alg: string, b: Buffer, enc: 'hex' | 'base64') =>
  createHash(alg).update(b).digest(enc);

it('lists every tarball and pins it', () => {
  const files = Object.values(list).map((v) => v.file);
  expect(
    readdirSync('vendor')
      .filter((f) => f.endsWith('.tgz'))
      .sort(),
  ).toEqual(files.sort());
  const overrides: Record<string, string> = json('package.json').pnpm?.overrides ?? {};
  const pinned = Object.entries(overrides).filter(([, s]) => s.startsWith('file:'));
  expect(Object.fromEntries(pinned)).toEqual(
    Object.fromEntries(Object.entries(list).map(([n, v]) => [n, `file:vendor/${v.file}`])),
  );
});

it.each(Object.entries(list))('%s matches its recorded hashes', (name, v) => {
  const bytes = readFileSync(join('vendor', v.file));
  expect(hash('sha256', bytes, 'hex')).toBe(v.sha256);
  const tarball = `file:vendor/${v.file}`;
  expect(lock).toContain(`${name}@${tarball}`);
  expect(lock).toContain(
    `resolution: {integrity: sha512-${hash('sha512', bytes, 'base64')}, tarball: ${tarball}}`,
  );
});

it('is declared at the pinned version', () => {
  const manifests = [
    'package.json',
    ...['apps', 'packages'].flatMap((d) =>
      readdirSync(d)
        .map((p) => join(d, p, 'package.json'))
        .filter(existsSync),
    ),
  ];
  for (const m of manifests) {
    const { dependencies, devDependencies } = json(m);
    const deps = { ...dependencies, ...devDependencies };
    for (const [name, v] of Object.entries(list))
      if (name in deps) expect(deps[name], m).toBe(v.version);
  }
});
