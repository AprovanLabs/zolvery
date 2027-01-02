import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const dir = new URL('.', import.meta.url);
const sheets = readdirSync(dir).filter((f) => f.endsWith('.css'));

/** Classes a stylesheet defines on their own, as in `.z-decks {` or `button.z-tile {`. */
function defined(css: string): Set<string> {
  const found = new Set<string>();
  // Commas inside `:where()` or `:is()` stay in one selector.
  for (const [, rule] of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{/g))
    for (const selector of rule.split(/,(?![^(]*\))/)) {
      const name = /^[a-z]*\.(z-[\w-]+)$/.exec(selector.trim())?.[1];
      if (name) found.add(name);
    }
  return found;
}

// A game may load several kit stylesheets, so a later one would override an earlier one.
it('defines each kit class in one stylesheet', () => {
  const owners = new Map<string, string[]>();
  for (const sheet of sheets)
    for (const name of defined(readFileSync(new URL(sheet, dir), 'utf8')))
      owners.set(name, [...(owners.get(name) ?? []), sheet]);
  expect(owners.size).toBeGreaterThan(0);
  const clashes = [...owners].filter(([, files]) => files.length > 1);
  expect(clashes.map(([name, files]) => `.${name} in ${files.join(' and ')}`)).toEqual([]);
});
