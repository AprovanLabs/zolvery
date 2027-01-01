import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, expect, it } from 'vitest';
import { readGame } from 'zolvery/compile';
import { buildTypes } from 'zolvery/maker/types';
import { TEMPLATES, templateFor } from 'zolvery/templates';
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

it('accepts the templates', () => {
  for (const t of TEMPLATES) expect(lang.check({ files: text(t.files) }), t.id).toEqual([]);
}, 30_000);

// One test per game, so the time allowed grows with the catalog.
it.each(readdirSync(at('../../../../games')).sort())(
  'accepts games/%s',
  async (slug) => {
    const files = text(await readGame(at(`../../../../games/${slug}`)));
    expect(lang.check({ files })).toEqual([]);
  },
  30_000,
);

it('finds type errors and completes kit members', () => {
  const src = `${templateFor('blank')!.files['game.tsx']}\nconst x: number = 'a';\n`;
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

it('accepts the shared game kit', () => {
  const src = `import { Board, Card, deal, deck, euchreRules, followSuit, Grid, grid, Hand, type Play, type PlayingCard, search, Token, Trick, useMove } from 'zolvery';
const g = grid(8);
export const hand: PlayingCard[] = deal(deck('euchre'), 4, 5).hands[0];
export const legal = (t: Play[]) => followSuit(hand, t, euchreRules('H'));
export const pick = search(0, { moves: (s) => [s + 1], apply: (_, m) => m, score: (s) => s });
export default function V() {
  const sel = useMove([{ from: 0, to: 1 }], (m) => m.to);
  return <Board><Card card="AS" /><Hand cards={hand} onPlay={() => {}} /><Trick plays={[]} />
    <Grid columns={g.cols} onCell={sel.pick} cell={(i) => ({ ...sel.cell(i), content: <Token seat={0} /> })} /></Board>;
}`;
  expect(lang.check({ files: { 'game.tsx': src } })).toEqual([]);
}, 30_000);
