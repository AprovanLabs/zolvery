import {
  addPoints,
  countOf,
  MIXED_DECK,
  type PartyRoster,
  promptBank,
  type Random,
  type RosterChoice,
  type RosterLimits,
  readRoster,
  refuse,
  turnTaker,
} from 'zolvery';
import text from './prompts.txt';

/** One deck for each group of related words. */
export const bank = promptBank(text);

export const SIZE = 12;
export const FEWEST = 2;
export const MOST = 4;
/** Extra points for finding every word, by how many were linked. */
export const BONUS: Record<number, number> = { 2: 1, 3: 3, 4: 6 };
/** Groups that have two words on the board. Every other group has one. */
export const PAIRS = 3;
export const TURNS = 6;
/** Points a turn the group may aim for. */
export const PACES = [3, 4, 5];
export const PACE = 4;

export const ROSTER: RosterLimits = {
  kinds: ['together'],
  min: 2,
  max: 8,
  start: { kind: 'together', count: 4 },
};

export const turnsFor = (players: number) => Math.max(TURNS, players);

/** Whether one word is built from the other, as "snowman" from "snow". */
export function kin(x: string, y: string) {
  const a = x.toLowerCase();
  const b = y.toLowerCase();
  const [s, l] = a.length < b.length ? [a, b] : [b, a];
  if (s.length < 4) return s.length === l.length ? s === l : l.startsWith(s) || l.endsWith(s);
  const root = s.endsWith('e') || s.endsWith('y') ? s.slice(0, -1) : s;
  return l.includes(root) || s.slice(0, 5) === l.slice(0, 5);
}

/** Fills the empty places (-1) of a board with unseen words from a mix of groups. */
export function fill(board: number[], used: number[], random: Random): number[] {
  const out = board.slice();
  const seen = new Set(used);
  const count = new Map<string, number>();
  const groups = bank.decks.map((d) => d.id);
  const put = (w: number) => {
    seen.add(w);
    const g = bank.home(w).id;
    count.set(g, (count.get(g) ?? 0) + 1);
  };
  for (const w of out) if (w >= 0) put(w);
  const having = (n: number) => groups.filter((g) => (count.get(g) ?? 0) === n);
  const fresh = (w: number) => !out.some((o) => o >= 0 && kin(bank.text(o), bank.text(w)));
  for (let i = 0; i < out.length; i++) {
    if (out[i] >= 0) continue;
    let pairs = 0;
    for (const n of count.values()) if (n > 1) pairs++;
    const empty = out.filter((w) => w < 0).length;
    const need = PAIRS - pairs;
    const pair = need > 0 && (need >= empty || random.next() < need / empty + 0.1);
    let w: number | undefined;
    for (const want of pair ? [1, 0] : [0, 1]) {
      for (const g of random.shuffle(having(want))) {
        w = bank.draw(g, 1, random, { seen, where: fresh })[0];
        if (w !== undefined) break;
      }
      if (w !== undefined) break;
    }
    // A remixed bank may have too few groups.
    w ??= bank.draw(MIXED_DECK, 1, random, { seen })[0];
    w ??= bank.draw(MIXED_DECK, 1, random, { seen: out })[0];
    if (w === undefined) return refuse(`The board needs ${SIZE} words`);
    out[i] = w;
    put(w);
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
  phase: 'setup' | 'pick' | 'guess' | 'reveal' | 'over';
  roster: PartyRoster | null;
  turns: number;
  target: number;
  board: number[];
  /** Places of the clue-giver's words. */
  picks: number[];
  /** Places the group chose. */
  guesses: number[];
  played: Turn[];
}

export interface Start {
  roster: RosterChoice;
  pace: number;
}

export const blank = (): State => ({
  phase: 'setup',
  roster: null,
  turns: TURNS,
  target: TURNS * PACE,
  board: [],
  picks: [],
  guesses: [],
  played: [],
});

export function begin(s: State, arg: Start, random: Random) {
  if (s.phase !== 'setup') refuse('The game has started');
  const roster = readRoster(arg?.roster, ROSTER);
  if (!PACES.includes(arg.pace)) refuse('Choose a target');
  s.roster = roster;
  s.turns = turnsFor(roster.names.length);
  s.target = s.turns * arg.pace;
  s.board = fill(new Array<number>(SIZE).fill(-1), [], random);
  s.phase = 'pick';
}

export const bonusFor = (t: Turn) => (t.found === t.words.length ? BONUS[t.found] : 0);
export const scoreOf = (t: Turn) => t.found + bonusFor(t);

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
  const t = {
    words: s.picks.map((c) => s.board[c]),
    found: s.guesses.filter((c) => s.picks.includes(c)).length,
  };
  addPoints(s.roster!, turnTaker(s.roster!, s.played.length), scoreOf(t));
  s.played.push(t);
  s.phase = 'reveal';
}

/** Starts the next turn, or ends the game after the last. */
export function next(s: State, random: Random) {
  if (s.phase !== 'reveal') refuse('Finish this turn first');
  if (s.played.length >= s.turns) {
    s.phase = 'over';
    return;
  }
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

export function verdict(s: State): string {
  const n = s.roster!.scores[0];
  return n >= s.target
    ? `Target reached with ${countOf(n)}`
    : `${countOf(n)}, ${s.target - n} short of the target`;
}
