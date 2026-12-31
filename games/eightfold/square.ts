// Rules and solver for Eightfold. A puzzle lists its words, with each word
// given at the start tied to a row or column: `crow@r1 able rare eyes ...`.
// Cells 0 to 3 are the rows and 4 to 7 the columns. Each holds a word's
// place in `words`, counted from 1.
import { type Answered, type Solutions, solutions } from 'zolvery';

export const SIZE = 4;
export const LINES = 8;
export const MOST_WORDS = 16;

export interface Square {
  /** The word bank, in alphabetical order. */
  words: string[];
  /** The words fixed at the start, one value per line. */
  given: number[];
}

const ALL = [0, 1, 2, 3, 4, 5, 6, 7];

/** The line crossing `line` at its `k`th letter. */
export const across = (line: number, k: number) => (line < SIZE ? SIZE + k : k);

export function spell({ words, given }: Square): string {
  return words
    .map((w, i) => {
      const at = given.indexOf(i + 1);
      return at < 0 ? w : `${w}@${at < SIZE ? 'r' : 'c'}${(at % SIZE) + 1}`;
    })
    .join(' ');
}

export function read(text: string): Square {
  const bad = () =>
    new Error(
      `A puzzle lists 8 to ${MOST_WORDS} different four-letter words and places at least one, like crow@r1 able rare ...`,
    );
  const parts = text.toLowerCase().split(/[\s,]+/);
  if (parts.length < LINES || parts.length > MOST_WORDS) throw bad();
  const placed: [string, number][] = [];
  const words = parts.map((p) => {
    const m = /^([a-z]{4})(?:@([rc])([1-4]))?$/.exec(p);
    if (!m) throw bad();
    if (m[2]) placed.push([m[1], (m[2] === 'r' ? 0 : SIZE) + Number(m[3]) - 1]);
    return m[1];
  });
  words.sort();
  if (words.some((w, i) => w === words[i - 1]) || !placed.length) throw bad();
  const given = ALL.map(() => 0);
  for (const [w, at] of placed) {
    if (given[at]) throw bad();
    given[at] = words.indexOf(w) + 1;
  }
  for (const at of ALL) {
    if (given[at] && clash({ words, given }, given, at, given[at]) >= 0) throw bad();
  }
  return { words, given };
}

/** The same puzzle with rows and columns swapped when `way` is odd. */
export function turn(text: string, way: number): string {
  const s = read(text);
  return way & 1 ? spell({ words: s.words, given: ALL.map((i) => s.given[(i + SIZE) % 8]) }) : text;
}

/** The first letter of `word` that disagrees with a crossing word on `line`, or -1. */
export function clash(s: Square, cells: readonly number[], line: number, word: number): number {
  const w = s.words[word - 1];
  for (let k = 0; k < SIZE; k++) {
    const other = cells[across(line, k)];
    if (other && other !== word && s.words[other - 1][line % SIZE] !== w[k]) return k;
  }
  return -1;
}

/** The letters known on `line`, with '' for each blank. */
export function letters(s: Square, cells: readonly number[], line: number): string[] {
  if (cells[line]) return s.words[cells[line] - 1].split('');
  const out: string[] = [];
  for (let k = 0; k < SIZE; k++) {
    const other = cells[across(line, k)];
    out.push(other ? s.words[other - 1][line % SIZE] : '');
  }
  return out;
}

/** The free words that fit `line`. */
export function fitting(s: Square, cells: readonly number[], line: number): number[] {
  const out: number[] = [];
  for (let v = 1; v <= s.words.length; v++) {
    if (!cells.includes(v) && clash(s, cells, line, v) < 0) out.push(v);
  }
  return out;
}

/**
 * Puts a word on a line, lifting it from wherever it was and lifting any
 * crossing word it disagrees with. Once every letter is known and each line
 * spells a different word of the bank, the rest fill in.
 */
export function write(cells: number[], line: number, word: number, s: Square) {
  if (word > s.words.length || s.given[line]) return;
  if (!word) {
    cells[line] = 0;
    return;
  }
  const from = cells.indexOf(word);
  if (from === line || (from >= 0 && s.given[from])) return;
  const lifted: number[] = [];
  const w = s.words[word - 1];
  for (let k = 0; k < SIZE; k++) {
    const j = across(line, k);
    const other = cells[j];
    if (!other || other === word || s.words[other - 1][line % SIZE] === w[k]) continue;
    if (s.given[j]) return;
    lifted.push(j);
  }
  if (from >= 0) cells[from] = 0;
  for (const j of lifted) cells[j] = 0;
  cells[line] = word;

  const full = cells.slice();
  for (const i of ALL) {
    if (full[i]) continue;
    const v = s.words.indexOf(letters(s, cells, i).join('')) + 1;
    if (!v || full.includes(v)) return;
    full[i] = v;
  }
  for (const i of ALL) cells[i] = full[i];
}

/** Finds ways to fill the square from its given words. */
export function search(s: Square, nodes = 3000): Solutions<number[]> {
  const now = s.given.slice();
  const n = s.words.length;
  // cross[a][i * 4 + j] has a bit for each word whose letter j matches letter i of word a.
  const cross: number[][] = [];
  for (let a = 0; a < n; a++) {
    const row: number[] = [];
    for (let i = 0; i < SIZE; i++) {
      for (let j = 0; j < SIZE; j++) {
        let mask = 0;
        for (let b = 0; b < n; b++) if (b !== a && s.words[a][i] === s.words[b][j]) mask |= 1 << b;
        row.push(mask);
      }
    }
    cross.push(row);
  }
  let free = (1 << n) - 1;
  for (const v of now) if (v) free &= ~(1 << (v - 1));
  return solutions<number[], number>(
    {
      choices() {
        let best = -1;
        let pick = 0;
        let fewest = 99;
        for (let line = 0; line < LINES; line++) {
          if (now[line]) continue;
          let can = free;
          for (let k = 0; k < SIZE && can; k++) {
            const other = now[across(line, k)];
            if (other) can &= cross[other - 1][(line % SIZE) * SIZE + k];
          }
          if (!can) return [];
          let count = 0;
          for (let m = can; m; m &= m - 1) count++;
          if (count < fewest) {
            fewest = count;
            best = line;
            pick = can;
          }
        }
        if (best < 0) return null;
        const list: number[] = [];
        for (let b = 0; b < n; b++) if (pick & (1 << b)) list.push(best * 32 + b + 1);
        return list;
      },
      play(c) {
        now[c >> 5] = c & 31;
        free &= ~(1 << ((c & 31) - 1));
      },
      undo(c) {
        now[c >> 5] = 0;
        free |= 1 << ((c & 31) - 1);
      },
      answer: () => now.slice(),
    },
    2,
    nodes,
  );
}

/** The line a hint fills: the open one with the most letters showing. */
export function next(s: Square & Answered): number {
  let best = -1;
  let most = -1;
  for (const i of ALL) {
    if (s.cells[i]) continue;
    const known = letters(s, s.cells, i).filter(Boolean).length;
    const worth = known === SIZE ? 0 : known + 1;
    if (worth > most) {
      most = worth;
      best = i;
    }
  }
  return best;
}
