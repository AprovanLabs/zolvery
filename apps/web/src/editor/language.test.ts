import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, expect, it } from 'vitest';
import { readGame } from 'zolvery/compile';
import { buildTypes } from 'zolvery/maker/types';
import { TEMPLATES } from 'zolvery/templates';
import { createLanguage } from './language';

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
let lang: ReturnType<typeof createLanguage>;
beforeAll(async () => {
  lang = createLanguage(await buildTypes(at('../../../../packages/kit/src')));
}, 30_000);

const text = (files: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(files).filter(([, v]) => typeof v === 'string')) as Record<
    string,
    string
  >;

it('accepts the templates and first-party games', async () => {
  for (const t of TEMPLATES) expect(lang.check({ files: text(t.files) }), t.id).toEqual([]);
  for (const slug of readdirSync(at('../../../../games'))) {
    const files = text(await readGame(at(`../../../../games/${slug}`)));
    expect(lang.check({ files }), slug).toEqual([]);
  }
}, 30_000);

it('finds type errors and completes kit members', () => {
  const src = `${TEMPLATES[2].files['game.tsx']}\nconst x: number = 'a';\n`;
  expect(lang.check({ files: { 'game.tsx': src } })[0].message).toMatch(/not assignable/);
  const more = `import { defineGame } from 'zolvery';\nexport const game = defineGame({ name: 'a', setup: () => ({ n: 1 }), moves: {}, bo });`;
  const c = lang.complete({
    files: { 'game.tsx': more },
    file: 'game.tsx',
    pos: more.indexOf('bo }') + 2,
  });
  expect(c?.items.map((i) => i.label)).toContain('boards');
  const h = lang.hover({
    files: { 'game.tsx': more },
    file: 'game.tsx',
    pos: more.indexOf('setup') + 1,
  });
  expect(h?.type).toContain('setup');
});
