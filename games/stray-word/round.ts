// Stray Word: one player holds a different word, and the group tries to catch them.
import {
  addPoints,
  choiceSetting,
  type Group,
  type GroupDef,
  isSeat,
  MIXED_DECK,
  nameOf,
  type PartyRoster,
  partyResult,
  partyRoster,
  placeOf,
  promptBank,
  type Random,
  type Result,
  refuse,
  regroup,
  type Setting,
  type Settings,
} from 'zolvery';
import text from './prompts.txt';

export const bank = promptBank(text, { mix: { name: 'All themes' } });

export const GROUP: GroupDef = { players: [4, 10], start: 5 };
/** Fewest players for a second Stray. */
export const CROWD = 8;
/** Times the clues go around the table. */
export const LAPS = 2;
export const CATCH = 1;
export const ESCAPE = 3;
export const MOST_ROUNDS = 50;

export const SETTINGS: Record<string, Setting> = {
  level: choiceSetting(
    'Words',
    [
      { value: 0, label: 'Mixed' },
      { value: 1, label: 'Easy' },
      { value: 2, label: 'Hard' },
    ],
    0,
    'Hard pairs are closer together.',
  ),
  deck: choiceSetting(
    'Theme',
    [bank.mix, ...bank.decks].map((d) => ({ value: d.id, label: d.name })),
  ),
  timer: choiceSetting('Talk timer', [
    { value: 0, label: 'Off' },
    { value: 60, label: '1 min' },
    { value: 120, label: '2 min' },
  ]),
  two: {
    type: 'toggle',
    label: 'Two Strays',
    description: 'Adds a second Stray when 8 or more play.',
    default: false,
  },
};

export interface Choices {
  deck: string;
  level: number;
  timer: number;
  two: boolean;
}

/** Players are named by their ids in the roster. */
export interface Round {
  pair: number;
  /** Whether the second word of the pair is the group's. */
  flip: boolean;
  /** Everyone dealt in. */
  players: number[];
  strays: number[];
  /** Who gives the first clue. Never a Stray. */
  first: number;
  /** The suspect the group picked, or -1 before the vote. */
  pick: number;
}

export interface State {
  phase: 'look' | 'clues' | 'vote' | 'reveal' | 'over';
  roster: PartyRoster;
  choices: Choices;
  rounds: Round[];
}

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

export function dealRound(all: number[], two: boolean, pair: number, random: Random): Round {
  const strays = random
    .shuffle(all)
    .slice(0, strayCount(all.length, two))
    .sort((a, b) => a - b);
  return {
    pair,
    flip: random.next() < 0.5,
    players: all.slice(),
    strays,
    first: random.pick(all.filter((p) => !strays.includes(p))),
    pick: -1,
  };
}

function draw(s: State, random: Random) {
  const pair = drawPair(s, s.choices, random);
  s.rounds.push(dealRound(s.roster.ids, s.choices.two, pair, random));
  s.phase = 'look';
}

export function begin(group: Group | undefined, settings: Settings, random: Random): State {
  const s: State = {
    phase: 'look',
    roster: partyRoster(group),
    choices: {
      deck: String(settings.deck ?? MIXED_DECK),
      level: Number(settings.level),
      timer: Number(settings.timer),
      two: settings.two === true,
    },
    rounds: [],
  };
  draw(s, random);
  return s;
}

/** Follows changes between rounds. */
export function change(s: State, group: Group, settings: Settings) {
  regroup(s.roster, group);
  s.choices.timer = Number(settings.timer);
  s.choices.two = settings.two === true;
}

/** Deals the next round, from another theme when one is given. */
export function deal(s: State, deck: string | null, random: Random) {
  if (s.phase !== 'reveal') refuse('Finish this round first');
  if (s.rounds.length >= MOST_ROUNDS) refuse('That was the last round');
  if (deck !== null) {
    if (typeof deck !== 'string' || !bank.deck(deck)) refuse('Pick a theme from the list');
    s.choices.deck = deck;
  }
  draw(s, random);
}

export function looked(s: State) {
  if (s.phase !== 'look') refuse('Everyone has seen their word');
  s.phase = 'clues';
}

export function talk(s: State) {
  if (s.phase !== 'clues') refuse('Give clues first');
  s.phase = 'vote';
}

/** What a player scored in a decided round. */
export function gain(r: Round, p: number): number {
  if (r.pick < 0 || !r.players.includes(p)) return 0;
  if (isStray(r, p)) return caught(r) ? 0 : ESCAPE;
  return caught(r) ? CATCH : 0;
}

/** Accuses the player at place `i` of the roster. */
export function accuse(s: State, i: number) {
  if (s.phase !== 'vote') refuse('Talk it over first');
  if (!isSeat(i, s.roster.names.length)) refuse('Pick one of the players');
  const r = current(s);
  r.pick = s.roster.ids[i];
  for (const p of r.players) addPoints(s.roster, placeOf(s.roster, p), gain(r, p));
  s.phase = 'reveal';
}

export function finish(s: State) {
  if (s.phase !== 'reveal') refuse('Finish this round first');
  s.phase = 'over';
}

/** "Sam" or "Sam and Ada". */
export const namesOf = (s: State, who: number[]) =>
  who.map((p) => nameOf(s.roster, p)).join(' and ');

export const headline = (r: Round) =>
  caught(r) ? 'The group wins' : r.strays.length > 1 ? 'The Strays win' : 'The Stray wins';

export function verdict(s: State): Result | null {
  if (s.phase !== 'over') return null;
  if (s.rounds.length > 1) return partyResult(s.roster);
  const r = s.rounds[0];
  const who = namesOf(s, r.strays);
  return partyResult(s.roster, {
    label: caught(r) ? `The group caught ${nameOf(s.roster, r.pick)}` : `${who} got away`,
  });
}
