// Stray Word: one player holds a different word, and the group tries to catch them.
import {
  addPoints,
  isSeat,
  MIXED_DECK,
  type PartyRoster,
  partyResult,
  partyRoster,
  promptBank,
  type Random,
  type Result,
  type RosterChoice,
  type RosterLimits,
  readRoster,
  refuse,
  seatOrder,
} from 'zolvery';
import text from './prompts.txt';

export const bank = promptBank(text, { mix: { name: 'All themes' } });

export const LIMITS: RosterLimits = {
  kinds: ['players'],
  min: 4,
  max: 10,
  start: { kind: 'players', count: 5 },
};
/** Fewest players for a second Stray. */
export const CROWD = 8;
/** Times the clues go around the table. */
export const LAPS = 2;
export const CATCH = 1;
export const ESCAPE = 3;
export const MOST_ROUNDS = 50;
/** 0 mixes both levels. */
export const LEVELS = [0, 1, 2];
/** Seconds of talk before the vote. 0 is no clock. */
export const TIMERS = [0, 60, 120];

export interface Choices {
  deck: string;
  level: number;
  timer: number;
  two: boolean;
}

export const START: Choices = { deck: MIXED_DECK, level: 0, timer: 0, two: false };

export interface Round {
  pair: number;
  /** Whether the second word of the pair is the group's. */
  flip: boolean;
  strays: number[];
  /** Who gives the first clue. Never a Stray. */
  first: number;
  /** The suspect the group picked, or -1 before the vote. */
  pick: number;
}

export interface State {
  phase: 'setup' | 'look' | 'clues' | 'vote' | 'reveal' | 'over';
  roster: PartyRoster;
  choices: Choices;
  rounds: Round[];
}

export const begin = (): State => ({
  phase: 'setup',
  roster: partyRoster(LIMITS.start!),
  choices: { ...START },
  rounds: [],
});

export const current = (s: State): Round => s.rounds[s.rounds.length - 1];
export const strayCount = (players: number, two: boolean) => (two && players >= CROWD ? 2 : 1);
export const isStray = (r: Round, p: number) => r.strays.includes(p);
export const caught = (r: Round) => isStray(r, r.pick);

/** The group's word, then the Stray's. */
export function wordsOf(r: Round): [string, string] {
  const [a, b] = bank.pair(r.pair);
  return r.flip ? [b, a] : [a, b];
}

export const wordFor = (r: Round, p: number) => wordsOf(r)[isStray(r, p) ? 1 : 0];

/** Pairs of other levels, which a picker of this level should count as gone. */
export const outside = (level: number) =>
  level ? bank.mix.ids.filter((p) => bank.level(p) !== level) : [];

export const leftOf = (s: State, c: Choices = s.choices) =>
  bank.count(c.deck, {
    seen: s.rounds.map((r) => r.pair),
    level: c.level || undefined,
  });

/** An unseen pair, preferring one that shares no word with earlier rounds. */
function drawPair(s: State, c: Choices, random: Random): number {
  const seen = s.rounds.map((r) => r.pair);
  const level = c.level || undefined;
  const used = new Set<string>();
  for (const p of seen) for (const w of bank.pair(p)) used.add(w);
  const fresh = bank.draw(c.deck, 1, random, {
    seen,
    level,
    where: (p) => !bank.pair(p).some((w) => used.has(w)),
  });
  const got = fresh.length ? fresh : bank.draw(c.deck, 1, random, { seen, level });
  if (!got.length) refuse('Those words are used up. Pick another theme');
  return got[0];
}

export function dealRound(players: number, two: boolean, pair: number, random: Random): Round {
  const all = seatOrder(players);
  const strays = random
    .shuffle(all)
    .slice(0, strayCount(players, two))
    .sort((a, b) => a - b);
  return {
    pair,
    flip: random.next() < 0.5,
    strays,
    first: random.pick(all.filter((p) => !strays.includes(p))),
    pick: -1,
  };
}

export type DealArgs = Partial<Choices> & { roster?: RosterChoice };

/** Deals the next round. The first deal also seats the players. */
export function deal(s: State, arg: DealArgs, random: Random) {
  if (s.phase !== 'setup' && s.phase !== 'reveal') refuse('Finish this round first');
  if (s.rounds.length >= MOST_ROUNDS) refuse('That was the last round');
  const a = (arg ?? {}) as DealArgs;
  const roster = s.phase === 'setup' ? readRoster(a.roster, LIMITS) : s.roster;
  const c: Choices = {
    deck: a.deck ?? s.choices.deck,
    level: a.level ?? s.choices.level,
    timer: a.timer ?? s.choices.timer,
    two: a.two ?? s.choices.two,
  };
  if (typeof c.deck !== 'string' || !bank.deck(c.deck)) refuse('Pick a theme from the list');
  if (!LEVELS.includes(c.level)) refuse('Pick a difficulty');
  if (!TIMERS.includes(c.timer)) refuse('Pick a timer');
  if (typeof c.two !== 'boolean') refuse('Pick one Stray or two');
  const n = roster.names.length;
  c.two = strayCount(n, c.two) === 2;
  const pair = drawPair(s, c, random);
  s.roster = roster;
  s.choices = c;
  s.rounds.push(dealRound(n, c.two, pair, random));
  s.phase = 'look';
}

export function looked(s: State) {
  if (s.phase !== 'look') refuse('Everyone has seen their word');
  s.phase = 'clues';
}

export function talk(s: State) {
  if (s.phase !== 'clues') refuse('Give clues first');
  s.phase = 'vote';
}

/** What each player scored in a decided round. */
export function gains(r: Round, players: number): number[] {
  const won = caught(r);
  return seatOrder(players).map((p) => {
    if (r.pick < 0) return 0;
    if (isStray(r, p)) return won ? 0 : ESCAPE;
    return won ? CATCH : 0;
  });
}

export function accuse(s: State, p: number) {
  if (s.phase !== 'vote') refuse('Talk it over first');
  const n = s.roster.names.length;
  if (!isSeat(p, n)) refuse('Pick one of the players');
  const r = current(s);
  r.pick = p;
  gains(r, n).forEach((g, i) => {
    addPoints(s.roster, i, g);
  });
  s.phase = 'reveal';
}

export function finish(s: State) {
  if (s.phase !== 'reveal') refuse('Finish this round first');
  s.phase = 'over';
}

/** "Sam" or "Sam and Ada". */
export const namesOf = (s: State, who: number[]) => who.map((p) => s.roster.names[p]).join(' and ');

export const headline = (r: Round) =>
  caught(r) ? 'The group wins' : r.strays.length > 1 ? 'The Strays win' : 'The Stray wins';

export function verdict(s: State): Result | null {
  if (s.phase !== 'over') return null;
  if (s.rounds.length > 1) return partyResult(s.roster);
  const r = s.rounds[0];
  const who = namesOf(s, r.strays);
  return partyResult(s.roster, {
    label: caught(r) ? `The group caught ${s.roster.names[r.pick]}` : `${who} got away`,
  });
}
