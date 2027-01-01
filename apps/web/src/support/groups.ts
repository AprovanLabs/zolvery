import { plain } from 'zolvery/browse';
import type { AppCatalog, AppGame } from 'zolvery/platform';

const byName = (a: AppGame, b: AppGame) => a.name.localeCompare(b.name, 'en');
/**
 * Every game once, by category and then by name. Games without a known category
 * come last. `query` keeps those whose name, description, or category has each word.
 */
export function groups(
  { categories, games }: Pick<AppCatalog, 'categories' | 'games'>,
  query = '',
) {
  const names = new Map<string, string>(categories.map((c) => [c.id, c.name]));
  const words = plain(query).split(/\s+/).filter(Boolean);
  const found = games.filter((g) => {
    const text = plain(`${g.name} ${g.description} ${names.get(g.category ?? '') ?? ''}`);
    return words.every((w) => text.includes(w));
  });
  return [
    ...categories.map((c) => ({
      id: c.id as string,
      name: c.name,
      games: found.filter((g) => g.category === c.id).sort(byName),
    })),
    {
      id: '',
      name: categories.length ? 'Other games' : 'All games',
      games: found.filter((g) => !g.category || !names.has(g.category)).sort(byName),
    },
  ].filter((g) => g.games.length);
}
