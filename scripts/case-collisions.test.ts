import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { expect, it } from 'vitest';

const MODULE = /(?:\.d)?\.(?:[cm]?[jt]s|[jt]sx)$/;

/** Paths that a case-insensitive filesystem, such as macOS's, can't tell apart. */
function collisions(files: readonly string[]): string[] {
  const paths = new Map<string, Set<string>>();
  const modules = new Map<string, Map<string, string>>();
  const note = (path: string) => {
    const k = path.toLowerCase();
    paths.set(k, (paths.get(k) ?? new Set()).add(path));
  };
  const module = (name: string, file: string) => {
    const k = name.toLowerCase();
    modules.set(k, (modules.get(k) ?? new Map()).set(name, file));
  };
  for (const file of files) {
    const parts = file.split('/');
    for (let i = 1; i <= parts.length; i++) note(parts.slice(0, i).join('/'));
    if (!MODULE.test(file)) continue;
    // An import without an extension finds any of these, and a folder's index too.
    const name = file.replace(MODULE, '');
    module(name, file);
    if (/(^|\/)index$/i.test(name) && name.includes('/')) module(name.slice(0, -6), file);
  }
  const found = [...paths.values()].filter((s) => s.size > 1).map((s) => [...s].sort());
  for (const m of modules.values()) if (m.size > 1) found.push([...m.values()].sort());
  return [...new Set(found.map((f) => f.join(' and ')))];
}

it('finds paths and modules that differ only in case', () => {
  expect(collisions(['a/marks.ts', 'a/Marks.tsx'])).toEqual(['a/Marks.tsx and a/marks.ts']);
  expect(collisions(['a/Board/index.ts', 'a/board.ts'])).toEqual([
    'a/Board/index.ts and a/board.ts',
  ]);
  expect(collisions(['a/logo.svg', 'a/Logo.svg'])).toEqual(['a/Logo.svg and a/logo.svg']);
  expect(collisions(['Art/a.png', 'art/b.png'])).toEqual(['Art and art']);
});

it('allows names that no import confuses', () => {
  expect(
    collisions([
      'a/marks.ts',
      'a/Marks.css',
      'a/marks.test.ts',
      'b/Marks.tsx',
      'a/x.d.ts',
      'a/x.js',
    ]),
  ).toEqual([]);
});

it('has no paths that collide on case-insensitive filesystems', () => {
  const files = execFileSync(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    },
  )
    .split('\0')
    .filter((f) => f && existsSync(f));
  expect(files.length).toBeGreaterThan(0);
  expect(collisions(files), 'Rename one of each pair').toEqual([]);
});
