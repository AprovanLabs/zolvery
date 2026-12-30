// Spelling words from a rack of letter tiles, held as one string.

/** The first tile of `rack` showing `letter` that isn't in `used`, or -1. */
export function freeTile(rack: string, letter: string, used: readonly number[] = []): number {
  if (letter.length !== 1) return -1;
  let i = rack.indexOf(letter);
  while (i >= 0 && used.includes(i)) i = rack.indexOf(letter, i + 1);
  return i;
}

/** Tiles of `rack` that spell `word`, or null when the letters aren't there. */
export function tilesFor(rack: string, word: string): number[] | null {
  const used: number[] = [];
  for (let k = 0; k < word.length; k++) {
    const i = freeTile(rack, word[k], used);
    if (i < 0) return null;
    used.push(i);
  }
  return used;
}

/** The word that `tiles` of `rack` spell. */
export const spell = (rack: string, tiles: readonly number[]) =>
  tiles.map((i) => rack[i] ?? '').join('');
