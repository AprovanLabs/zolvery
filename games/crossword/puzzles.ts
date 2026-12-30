import { dayNumber } from 'zolvery';
import clueList from './clues.txt';
import { layout, spell } from './crossword';
import bank from './puzzles.txt';

/** A puzzle as daily content: rows with '#' for blocks, and clues in numbered order. */
export interface Content {
  grid: string[];
  across: string[];
  down: string[];
}

const STRIDE = 30;
export const count = () => Math.floor(bank.length / STRIDE);
export const rowsAt = (i: number) => bank.slice(i * STRIDE, i * STRIDE + STRIDE - 1).split('/');

/** Each day takes the next puzzle, so none repeats until all have run. */
export function forDay(day: string) {
  const n = dayNumber(day);
  const total = count();
  const i = ((n % total) + total) % total;
  return { i, round: Math.floor(n / total) };
}

export function clues(): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const line of clueList.trim().split('\n')) {
    const [w, c] = line.split('=');
    out.set(w, c.split('|'));
  }
  return out;
}

function clueFor(word: string, turn: number): string {
  let at = clueList.startsWith(`${word}=`) ? 0 : clueList.indexOf(`\n${word}=`) + 1;
  at += word.length + 1;
  const all = clueList.slice(at, clueList.indexOf('\n', at)).split('|');
  return all[turn % all.length];
}

export function banked(i: number, round = 0): Content {
  const rows = rowsAt(i);
  const { entries } = layout(rows.join(''), 5, 5);
  const out: Content = { grid: rows, across: [], down: [] };
  for (const e of entries) {
    (e.down ? out.down : out.across).push(clueFor(spell(rows.join(''), e), i + round));
  }
  return out;
}

/** Checks content and returns the solution with one clue per entry. */
export function read(content: any) {
  const bad = (why: string): never => {
    throw new Error(`A crossword needs ${why}`);
  };
  if (typeof content !== 'object' || content === null) bad('a grid and clues');
  const { grid, across, down } = content;
  const rows = Array.isArray(grid) ? grid.length : 0;
  if (rows < 3 || rows > 9) bad('a grid of 3 to 9 rows');
  const lines: string[] = grid.map((r: unknown) => (typeof r === 'string' ? r.toLowerCase() : ''));
  const cols = lines[0].length;
  if (cols < 3 || cols > 9 || !lines.every((r) => r.length === cols && /^[a-z#]+$/.test(r))) {
    bad('rows of 3 to 9 letters or #, all the same length');
  }
  const solution = lines.join('');
  const { entries } = layout(solution, rows, cols);
  const used = new Set(entries.flatMap((e) => e.cells));
  if (!entries.length) bad('at least one word');
  for (let i = 0; i < solution.length; i++) {
    if (solution[i] !== '#' && !used.has(i)) bad('every letter in a word');
  }
  const lists = [across, down].map((list, side) => {
    const n = entries.filter((e) => e.down === !!side).length;
    const ok =
      Array.isArray(list) &&
      list.length === n &&
      list.every((c) => typeof c === 'string' && c.trim() && c.length <= 120);
    if (!ok) bad(`${n} ${side ? 'down' : 'across'} clues in numbered order`);
    return (list as string[]).map((c) => c.trim());
  });
  return { rows, cols, solution, clues: [...lists[0], ...lists[1]] };
}

/** Finds the banked solution that fits these clues, for the bot. */
export function recall(letters: string, given: string[]): string | null {
  const known = clues();
  const { entries } = layout(letters, 5, 5);
  const shape = letters.replace(/[^#]/g, '.');
  for (let i = 0; i < count(); i++) {
    const s = rowsAt(i).join('');
    if (s.replace(/[^#]/g, '.') !== shape) continue;
    if (entries.every((e, k) => known.get(spell(s, e))?.includes(given[k]))) return s;
  }
  return null;
}
