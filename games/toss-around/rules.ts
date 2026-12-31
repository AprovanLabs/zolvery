import {
  addPoints,
  closeTurn,
  countMarks,
  hiddenTime,
  MIXED_DECK,
  type PartyRoster,
  type PartyTurn,
  partyRoster,
  promptBank,
  type Random,
  type RosterChoice,
  type RosterLimits,
  readMarks,
  readRoster,
  refuse,
  seenPrompts,
} from 'zolvery';
import text from './prompts.txt';

export const bank = promptBank(text, { mix: { hint: 'A little of everything', figure: 'flame' } });

export type Mode = 'classic' | 'sidestep';
export const MODES: Mode[] = ['classic', 'sidestep'];
export const TARGETS = [3, 5, 7];
export const LIMITS: RosterLimits = { kinds: ['teams'], min: 2, max: 2 };
/** Skips each team has in a round. */
export const SKIPS = 3;
export const STACK = 50;
export const FEWEST = 15;
/** Bounds of the hidden timer, in seconds. */
export const FUSE: Record<Mode, [number, number]> = { classic: [45, 75], sidestep: [60, 90] };

/** Words the clue-giver may not say, or none for a plain card. */
export function offLimits(p: number): string[] {
  const f = bank.fields(p)[1];
  return f ? f.split(',') : [];
}
const fits = (mode: Mode) =>
  mode === 'sidestep' ? (p: number) => offLimits(p).length > 0 : undefined;

export interface Round extends PartyTurn {
  /** The team that scored. */
  winner: number;
  /** Ended by a slip with no skips left. */
  slipped: boolean;
  /** Players moved the point by hand. */
  swapped: boolean;
}

export interface State {
  phase: 'setup' | 'play' | 'recap' | 'over';
  roster: PartyRoster;
  mode: Mode;
  target: number;
  deck: string;
  stack: number[];
  fuse: number;
  rounds: Round[];
}

export interface Start {
  deck: string;
  roster?: RosterChoice;
  mode?: Mode;
  target?: number;
}

export const begin = (): State => ({
  phase: 'setup',
  roster: partyRoster({ kind: 'teams', count: 2 }),
  mode: 'classic',
  target: 5,
  deck: MIXED_DECK,
  stack: [],
  fuse: 0,
  rounds: [],
});

export const other = (team: number) => 1 - team;

/** The team holding the screen after these marks. */
export const holder = (first: number, marks: string) => (first + countMarks(marks)) % 2;

/** Skips each team has used. */
export function used(first: number, marks: string): number[] {
  const out = [0, 0];
  let at = first;
  for (const m of marks) {
    if (m === '1') at = other(at);
    else out[at]++;
  }
  return out;
}

/** How many words each team got. */
export function gotBy(first: number, marks: string): number[] {
  const out = [0, 0];
  for (let i = 0; i < countMarks(marks); i++) out[(first + i) % 2]++;
  return out;
}

/** The team that lost the last round starts the next. */
export const starter = (s: State) => {
  const last = s.rounds[s.rounds.length - 1];
  return last ? other(last.winner) : 0;
};

export const finished = (s: State) => s.roster.scores.some((n) => n >= s.target);

export const leftIn = (s: State, deck: string, mode = s.mode) =>
  bank.count(deck, { seen: seenPrompts(s.rounds), where: fits(mode) });

export function deal(s: State, arg: Start, random: Random) {
  if (finished(s)) refuse('The game is over');
  const a = arg ?? ({} as Start);
  if (typeof a.deck !== 'string' || !bank.deck(a.deck)) refuse('Pick a deck from the list');
  if (!s.rounds.length) {
    if (a.roster !== undefined) s.roster = readRoster(a.roster, LIMITS);
    if (a.mode !== undefined) {
      if (!MODES.includes(a.mode)) refuse('Pick a way to play');
      s.mode = a.mode;
    }
    if (a.target !== undefined) {
      if (!TARGETS.includes(a.target)) refuse('Pick how many points win');
      s.target = a.target;
    }
  }
  const seen = seenPrompts(s.rounds);
  const where = fits(s.mode);
  let deck = a.deck;
  if (bank.count(deck, { seen, where }) < FEWEST) {
    if (!s.rounds.length) refuse('That deck is used up. Pick another');
    deck = MIXED_DECK;
  }
  let stack = bank.draw(deck, STACK, random, { seen, where });
  if (stack.length < FEWEST) stack = bank.draw(deck, STACK, random, { where });
  s.deck = deck;
  s.stack = stack;
  s.fuse = hiddenTime(random, FUSE[s.mode]);
  s.phase = 'play';
}

export function record(s: State, arg: string) {
  if (s.phase !== 'play') refuse('Start a round first');
  const marks = readMarks(arg, s.stack.length, s.mode === 'sidestep' ? '10x' : '10');
  const first = starter(s);
  const skips = [0, 0];
  let at = first;
  let slipped = false;
  for (const m of marks) {
    if (slipped) refuse('That round was already over');
    if (m === '1') at = other(at);
    else if (skips[at] < SKIPS) skips[at]++;
    else if (m === 'x') slipped = true;
    else refuse('No skips left');
  }
  const t = closeTurn(s.deck, first, s.stack, marks);
  if (slipped) t.open = -1;
  const winner = other(at);
  s.rounds.push({ ...t, winner, slipped, swapped: false });
  addPoints(s.roster, winner, 1);
  s.stack = [];
  s.phase = 'recap';
}

/** Gives the last round's point to the other team. */
export function swap(s: State) {
  if (s.phase !== 'recap') refuse('That round is closed');
  const r = s.rounds[s.rounds.length - 1];
  addPoints(s.roster, r.winner, -1);
  r.winner = other(r.winner);
  r.swapped = !r.swapped;
  addPoints(s.roster, r.winner, 1);
}

export function finish(s: State) {
  if (s.phase !== 'recap') refuse('Finish a round first');
  s.phase = 'over';
}
