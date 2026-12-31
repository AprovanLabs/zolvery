import { type Random, refuse } from 'zolvery';
import text from './words.txt';

export const SIZE = 12;
export const FEWEST = 2;
export const MOST = 4;
/** Extra points for finding every word, by how many were linked. */
export const BONUS: Record<number, number> = { 2: 1, 3: 3, 4: 6 };
/** Groups that have two words on the board. Every other group has one. */
export const PAIRS = 3;
export const TURNS = 6;
/** Points a turn the group aims for. */
export const PACE = 4;

export interface Bank {
  words: string[];
  /** The group of each word. */
  group: number[];
  groups: number[][];
}

let held: Bank | null = null;
export function bank(): Bank {
  if (held) return held;
  const b: Bank = { words: [], group: [], groups: [] };
  for (const line of text.split('\n')) {
    if (!line) continue;
    const ids: number[] = [];
    for (const w of line.slice(line.indexOf(': ') + 2).split(' ')) {
      ids.push(b.words.length);
      b.words.push(w);
      b.group.push(b.groups.length);
    }
    b.groups.push(ids);
  }
  held = b;
  return b;
}

export const wordOf = (id: number) => {
  const w = bank().words[id];
  return w[0].toUpperCase() + w.slice(1);
};

export const turnsFor = (players: number) => Math.max(TURNS, players);
export const targetFor = (turns: number) => turns * PACE;

/** Whether one word is built from the other, as "snowman" from "snow". */
export function kin(a: string, b: string) {
  const [s, l] = a.length < b.length ? [a, b] : [b, a];
  if (s.length < 4) return s.length === l.length ? s === l : l.startsWith(s) || l.endsWith(s);
  const root = s.endsWith('e') || s.endsWith('y') ? s.slice(0, -1) : s;
  return l.includes(root) || s.slice(0, 5) === l.slice(0, 5);
}

/** Fills the empty places (-1) of a board with unseen words from a mix of groups. */
export function fill(board: number[], used: number[], random: Random): number[] {
  const { words, group, groups } = bank();
  const out = board.slice();
  const taken = new Set(used);
  const count = groups.map(() => 0);
  for (const w of out) {
    if (w < 0) continue;
    taken.add(w);
    count[group[w]]++;
  }
  const all = groups.map((_, g) => g);
  const draw = (g: number) => {
    const ids = groups[g];
    for (let tries = 0; tries < 40; tries++) {
      const w = random.pick(ids);
      if (taken.has(w)) continue;
      if (out.some((o) => o >= 0 && kin(words[o], words[w]))) continue;
      return w;
    }
    return -1;
  };
  for (let i = 0; i < out.length; i++) {
    if (out[i] >= 0) continue;
    const pairs = count.filter((n) => n > 1).length;
    const empty = out.filter((w) => w < 0).length;
    const singles = count.filter((n) => n === 1).length;
    const need = PAIRS - pairs;
    const pair = need > 0 && singles > 0 && (need >= empty || random.next() < need / empty + 0.1);
    let w = -1;
    for (const want of pair ? [1, 0] : [0, 1]) {
      for (const g of random.shuffle(all.filter((g) => count[g] === want))) {
        w = draw(g);
        if (w >= 0) break;
      }
      if (w >= 0) break;
    }
    // Only a board edited by a maker can run this short.
    if (w < 0) w = random.pick(words.map((_, k) => k).filter((k) => !out.includes(k)));
    out[i] = w;
    taken.add(w);
    count[group[w]]++;
  }
  return out;
}

export interface Turn {
  /** The clue-giver's words. */
  words: number[];
  /** How many of them were found. */
  found: number;
}

export interface State {
  phase: 'pick' | 'guess' | 'reveal' | 'over';
  players: number;
  turns: number;
  target: number;
  board: number[];
  /** Places of the clue-giver's words. */
  picks: number[];
  /** Places the group chose, in the order chosen. */
  guesses: number[];
  played: Turn[];
}

export function begin(players: number, random: Random): State {
  const turns = turnsFor(players);
  return {
    phase: 'pick',
    players,
    turns,
    target: targetFor(turns),
    board: fill(new Array<number>(SIZE).fill(-1), [], random),
    picks: [],
    guesses: [],
    played: [],
  };
}

export const bonusFor = (t: Turn) => (t.found === t.words.length ? BONUS[t.found] : 0);
export const scoreOf = (t: Turn) => t.found + bonusFor(t);
export const total = (s: State) => s.played.reduce((n, t) => n + scoreOf(t), 0);

function places(cells: unknown, least: number, most: number): number[] {
  const why = least === most ? `Choose ${most} words` : `Choose ${least} to ${most} words`;
  if (!Array.isArray(cells) || cells.length < least || cells.length > most) return refuse(why);
  cells.forEach((c, i) => {
    if (!Number.isInteger(c) || c < 0 || c >= SIZE || cells.indexOf(c) !== i)
      refuse('Choose different words on the board');
  });
  return cells.slice();
}

export function link(s: State, cells: number[]) {
  if (s.phase !== 'pick') refuse('The words are already chosen');
  s.picks = places(cells, FEWEST, MOST);
  s.phase = 'guess';
}

export function guess(s: State, cells: number[]) {
  if (s.phase !== 'guess') refuse('Wait for the clue first');
  const n = s.picks.length;
  s.guesses = places(cells, n, n);
  s.played.push({
    words: s.picks.map((c) => s.board[c]),
    found: s.guesses.filter((c) => s.picks.includes(c)).length,
  });
  s.phase = s.played.length >= s.turns ? 'over' : 'reveal';
}

export function next(s: State, random: Random) {
  if (s.phase !== 'reveal') refuse('Finish this turn first');
  const used: number[] = [];
  for (const t of s.played) used.push(...t.words);
  s.board = fill(
    s.board.map((w, i) => (s.picks.includes(i) ? -1 : w)),
    used,
    random,
  );
  s.picks = [];
  s.guesses = [];
  s.phase = 'pick';
}

export const points = (n: number) => `${n} ${n === 1 ? 'point' : 'points'}`;
