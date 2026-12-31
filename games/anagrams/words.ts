import {
  type Random,
  type Result,
  refuse,
  type Seat,
  type Strength,
  tilesFor,
  wordList,
} from 'zolvery';
import sets from './sets.txt';
import list from './words.txt';

export const SHORTEST = 3;
/** Turns each player gets in a round. */
export const EACH = 4;
export const ROUNDS: Record<string, number> = { short: 2, long: 4 };
/** Points for a word, by length. */
export const POINTS = [0, 0, 0, 1, 2, 4, 7, 12];
export const points = (word: string) => POINTS[word.length] ?? 0;

const WORDS = wordList(list, SHORTEST);
// Each line holds familiar words for one set of letters, longest first. The
// first word uses all seven.
const SETS = sets.split('\n').filter(Boolean);
export const COUNT = SETS.length;
export const known = (set: number) => SETS[set].split(' ');

export interface Claim {
  seat: Seat;
  /** Empty for a pass. */
  word: string;
}

export interface State {
  sets: number[];
  round: number;
  rack: string;
  claims: Claim[];
  scores: number[];
  /** True between rounds and after the last one. */
  done: boolean;
  /** Seats ready for the next round. */
  ready: boolean[];
}

function scramble(word: string, random: Random, avoid: string[]) {
  let rack = word;
  for (let i = 0; i < 12 && avoid.includes(rack); i++)
    rack = random.shuffle(word.split('')).join('');
  return rack;
}

function deal(s: State, random: Random) {
  const words = known(s.sets[s.round]);
  s.rack = scramble(words[0], random, words);
  s.claims = [];
  s.done = false;
  s.ready = [false, false];
}

export function start(rounds: number, random: Random): State {
  const picked: number[] = [];
  while (picked.length < rounds) {
    const i = random.int(0, COUNT - 1);
    if (!picked.includes(i)) picked.push(i);
  }
  const s: State = {
    sets: picked,
    round: 0,
    rack: '',
    claims: [],
    scores: [0, 0],
    done: false,
    ready: [],
  };
  deal(s, random);
  return s;
}

export const starter = (round: number): Seat => round % 2;
export const acting = (s: State): Seat[] =>
  s.done ? [0, 1].filter((i) => !s.ready[i]) : [(starter(s.round) + s.claims.length) % 2];

export const taken = (claims: readonly Claim[], word: string) =>
  claims.find((c) => c.word === word);

/** Why `word` can't be claimed, or null when it can. */
export function problem(s: Pick<State, 'rack' | 'claims'>, word: unknown): string | null {
  if (typeof word !== 'string' || !/^[a-z]+$/.test(word)) return 'Spell a word';
  if (word.length < SHORTEST) return 'Use three letters or more';
  if (!tilesFor(s.rack, word)) return 'Use only these letters, each once';
  const up = word.toUpperCase();
  if (taken(s.claims, word)) return `${up} is already taken`;
  if (!WORDS.has(word)) return `${up} isn't in the word list`;
  return null;
}

function record(s: State, seat: Seat, word: string) {
  const before = s.claims[s.claims.length - 1];
  s.claims.push({ seat, word });
  s.scores[seat] += points(word);
  if (s.claims.length >= EACH * 2 || (!word && before && !before.word)) s.done = true;
}

export function claim(s: State, seat: Seat, word: unknown) {
  if (s.done) refuse('This round is over');
  const why = problem(s, word);
  if (why) refuse(why);
  record(s, seat, word as string);
}

export function pass(s: State, seat: Seat) {
  if (s.done) refuse('This round is over');
  record(s, seat, '');
}

/** `both` moves on at once, for two people sharing a device. */
export function next(s: State, seat: Seat, random: Random, both?: unknown) {
  if (!s.done) refuse('This round is still going');
  s.ready[seat] = true;
  if (both !== true && !s.ready.every(Boolean)) return;
  s.round++;
  deal(s, random);
}

export const roundScore = (claims: readonly Claim[], seat: Seat) =>
  claims.reduce((n, c) => n + (c.seat === seat ? points(c.word) : 0), 0);

const open = (s: State) => known(s.sets[s.round]).filter((w) => !taken(s.claims, w));

/** The longest familiar words nobody claimed. */
export const missed = (s: State, n = 5) => open(s).slice(0, n);

export function outcome(s: State): Result | null {
  if (!s.done || s.round < s.sets.length - 1) return null;
  const [a, b] = s.scores;
  if (a === b) return { winners: [], label: `Tied at ${a}` };
  return { winners: [a > b ? 0 : 1], label: `${Math.max(a, b)} to ${Math.min(a, b)}` };
}

/** How often a computer player finds a word of each length. */
const FINDS: Record<Strength, number[]> = {
  easy: [0, 0, 0, 40, 45, 14, 3, 0.5],
  medium: [0, 0, 0, 18, 40, 32, 9, 2],
  hard: [0, 0, 0, 6, 26, 40, 22, 7],
};

export function choose(s: State, strength: Strength, random: Random): string {
  const words = open(s);
  if (!words.length) return '';
  const odds = FINDS[strength] ?? FINDS.medium;
  const lengths = [3, 4, 5, 6, 7].filter((n) => words.some((w) => w.length === n));
  let roll = random.next() * lengths.reduce((t, n) => t + odds[n], 0);
  let length = lengths[0];
  for (const n of lengths) {
    length = n;
    roll -= odds[n];
    if (roll < 0) break;
  }
  return random.pick(words.filter((w) => w.length === length));
}
